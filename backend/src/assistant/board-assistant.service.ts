import {
  GatewayTimeoutException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AiUsageService } from '../ai/ai-usage.service';
import {
  LLM_CLIENT,
  type LlmClient,
  type LlmToolResult,
} from '../ai/llm-client';
import { alsHttpAusnahme, LlmFehler } from '../ai/llm-fehler';
import type { Env } from '../config/env.schema';
import { AiUsageOutcome } from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { nutzerNachricht, SYSTEM_PROMPT } from './board-assistant.prompt';
import { kalendertag } from './kalendertag';
import { MAX_VORSCHLAEGE, type Vorschlag } from './vorschlag';
import type { Werkzeug, WerkzeugErgebnis, WerkzeugKontext } from './werkzeug';
import { aufgabeVorschlagen } from './werkzeuge/aufgabe-vorschlagen';
import { aufgabenSuchen } from './werkzeuge/aufgaben-suchen';

/**
 * Die Uhr der Schleife, als austauschbarer Provider.
 *
 * Die Gesamtfrist ist eine Bedingung, die von einer Uhr abhaengt. Ein Test,
 * der sie abwartet, prueft sie nur WAHRSCHEINLICH - die Lehre aus Sprint 2,
 * 3 und 4. Mit einer eigenen Uhr stellt der Test die Zeit HER.
 */
export const ASSISTENT_UHR = Symbol('ASSISTENT_UHR');
export type Uhr = () => number;

/** Ausgabe-Tokens je Modellaufruf (ADR-022, Entscheidung 6). */
export const MAX_TOKENS_JE_SCHRITT = 2000;

export interface AssistentAnfrage {
  organizationId: string;
  projectId: string;
  userId: string;
  frage: string;
}

export interface AssistentAntwort {
  antwort: string;
  /** Aufgaben zum Anlegen per Klick - gespeichert ist keine davon. */
  vorschlaege: Vorschlag[];
}

export interface AssistentStatus {
  aktiv: boolean;
  demo: { verbleibend: number; gesamt: number } | null;
}

/** Was nach einer Frage gebucht und geloggt wird. */
interface Protokoll {
  schritte: number;
  inputTokens: number;
  outputTokens: number;
  ergebnis: AiUsageOutcome;
  werkzeuge: string[];
  vorschlaege: number;
}

/**
 * Der Board-Assistent: eine selbstgeschriebene Agent-Schleife (ADR-022).
 *
 * ============================================================================
 * WARUM EINE EIGENE SCHLEIFE STATT DES TOOL-RUNNERS AUS DEM SDK
 * ============================================================================
 * Der Tool-Runner ist im TypeScript-SDK Beta. Und an jedem Schritt muss
 * DevBoard eingreifen: Restzeit pruefen, den Mandanten vom Server in die
 * Werkzeuge geben, ungueltige Eingaben als Fehler ans Modell zurueckgeben,
 * Verbrauch zaehlen. In der eigenen Schleife steht das an einer Stelle und
 * ist lesbar - und genau diese Schleife ist das, was man an einem Agenten
 * erklaeren koennen muss.
 */
@Injectable()
export class BoardAssistantService {
  private readonly logger = new Logger(BoardAssistantService.name);
  private readonly werkzeuge: Werkzeug[];
  private readonly modell: string;
  private readonly maxSchritte: number;
  private readonly timeoutJeAufruf: number;
  private readonly gesamtfrist: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly verbrauch: AiUsageService,
    @Inject(LLM_CLIENT) private readonly llm: LlmClient,
    @Inject(ASSISTENT_UHR) private readonly uhr: Uhr,
    config: ConfigService<Env, true>,
  ) {
    this.werkzeuge = [aufgabenSuchen(prisma), aufgabeVorschlagen(prisma)];
    this.modell = config.get('AI_MODEL', { infer: true });
    this.maxSchritte = config.get('AI_MAX_STEPS', { infer: true });
    this.timeoutJeAufruf = config.get('AI_TIMEOUT_MS', { infer: true });
    this.gesamtfrist = config.get('AI_DEADLINE_MS', { infer: true });
  }

  /** Fuer GET .../assistant/status - das Frontend blendet danach das Feld ein. */
  async status(organizationId: string): Promise<AssistentStatus> {
    return {
      aktiv: this.llm.isEnabled(),
      demo: await this.verbrauch.demoKontingent(organizationId),
    };
  }

  async beantworte(anfrage: AssistentAnfrage): Promise<AssistentAntwort> {
    // Reihenfolge der Vorpruefungen: Jede faengt einen Fall ab, BEVOR etwas
    // kostet. Keine davon ruft das Modell auf, keine bucht.

    // 1. Ausgeschaltet (kein Key): 503, wie im Plan.
    if (!this.llm.isEnabled()) {
      throw alsHttpAusnahme(new LlmFehler('nicht_konfiguriert'));
    }

    // 2. Das Projekt gehoert zur Organisation und ist nicht archiviert -
    // in der WHERE-Bedingung, nicht in einem `if` danach. Ein Projekt einer
    // fremden Organisation ist hier nicht "verboten", sondern nicht da: 404.
    const projekt = await this.prisma.project.findFirst({
      where: {
        id: anfrage.projectId,
        organizationId: anfrage.organizationId,
        archivedAt: null,
      },
      select: { id: true },
    });
    if (!projekt) {
      throw new NotFoundException('Projekt nicht gefunden');
    }

    // 3. Grenzen (Scheibe 2): 429 mit Grund, kein Modellaufruf.
    const beginn = this.uhr();
    await this.verbrauch.pruefeGrenzen(
      anfrage.organizationId,
      new Date(beginn),
    );

    const kontext: WerkzeugKontext = {
      organizationId: anfrage.organizationId,
      projectId: anfrage.projectId,
      heute: kalendertag(new Date(beginn)),
    };
    const protokoll: Protokoll = {
      schritte: 0,
      inputTokens: 0,
      outputTokens: 0,
      // Vorbelegt mit dem schlechtesten Ausgang: Endet die Schleife durch
      // eine unerwartete Ausnahme, steht ERROR in der Buchung, ohne dass
      // jeder Ausgang daran denken muss.
      ergebnis: AiUsageOutcome.ERROR,
      werkzeuge: [],
      vorschlaege: 0,
    };

    try {
      return await this.schleife(anfrage.frage, kontext, beginn, protokoll);
    } finally {
      // Gebucht wird IMMER - auch bei Abbruch und Fehler, mit dem bis dahin
      // Verbrauchten. Verbraucht ist verbraucht.
      await this.bucheUndProtokolliere(anfrage, beginn, protokoll);
    }
  }

  /**
   * Die Schleife selbst. Pro Durchlauf ein Modellaufruf; das Modell
   * antwortet entweder endgueltig oder verlangt Werkzeuge.
   */
  private async schleife(
    frage: string,
    kontext: WerkzeugKontext,
    beginn: number,
    protokoll: Protokoll,
  ): Promise<AssistentAntwort> {
    const gespraech = this.llm.startConversation(
      nutzerNachricht(frage, new Date(beginn)),
    );
    // Lebt nur fuer diese eine Frage - keine Gespraechshistorie (ADR-022).
    const vorschlaege: Vorschlag[] = [];

    for (let schritt = 1; schritt <= this.maxSchritte; schritt += 1) {
      // Die Restzeit VOR jedem Schritt. Ohne Gesamtfrist waeren 5 Schritte
      // x 15 s x 2 Versuche des SDK zweieinhalb Minuten - laenger, als ein
      // Mensch vor einem Ladekreis wartet.
      const rest = this.gesamtfrist - (this.uhr() - beginn);
      if (rest <= 0) {
        protokoll.ergebnis = AiUsageOutcome.TIMEOUT;
        throw new GatewayTimeoutException(
          'Der Assistent hat zu lange gebraucht. Bitte versuche es noch einmal.',
        );
      }

      protokoll.schritte = schritt;
      const { result, usage } = await this.rufeModellAuf(
        gespraech,
        // Der einzelne Aufruf darf nie laenger dauern als die Frage noch
        // Zeit hat - sonst waere die Gesamtfrist nur eine Absichtserklaerung.
        Math.min(this.timeoutJeAufruf, rest),
        protokoll,
      );
      protokoll.inputTokens += usage.inputTokens;
      protokoll.outputTokens += usage.outputTokens;

      switch (result.kind) {
        case 'final':
          protokoll.ergebnis = AiUsageOutcome.OK;
          return { antwort: result.text, vorschlaege };

        // Kein fachlicher Wiederholungsversuch (ADR-022, Punkt 10): Dieselbe
        // Anfrage endet erneut genauso und kostet nur noch einmal.
        case 'incomplete':
          protokoll.ergebnis = AiUsageOutcome.INCOMPLETE;
          throw new UnprocessableEntityException(
            'Die Antwort ist zu lang geworden. Bitte stelle die Frage enger.',
          );
        case 'refused':
          protokoll.ergebnis = AiUsageOutcome.REFUSED;
          throw new UnprocessableEntityException(
            'Diese Frage kann der Assistent nicht beantworten.',
          );

        case 'tool_calls': {
          const ergebnisse: LlmToolResult[] = [];
          for (const aufruf of result.calls) {
            protokoll.werkzeuge.push(aufruf.name);
            const { ergebnis, vorschlag } = await this.fuehreAus(
              aufruf,
              kontext,
            );
            if (!vorschlag) {
              ergebnisse.push(ergebnis);
            } else if (vorschlaege.length < MAX_VORSCHLAEGE) {
              vorschlaege.push(vorschlag);
              protokoll.vorschlaege = vorschlaege.length;
              ergebnisse.push(ergebnis);
            } else {
              // Die Grenze zaehlt der SERVICE, nicht das Werkzeug: Nur er
              // sieht alle Aufrufe einer Frage. Das Modell erfaehrt es als
              // Fehler - sonst behauptete es in der Antwort einen vierten
              // Vorschlag, den niemand sieht.
              ergebnisse.push({
                id: aufruf.id,
                content: `Höchstens ${MAX_VORSCHLAEGE} Vorschläge je Frage; dieser wurde nicht angezeigt.`,
                isError: true,
              });
            }
          }
          // Alle Ergebnisse eines Schritts auf einmal: Die API erwartet sie in
          // EINER Nachricht (Scheibe 1, AnthropicConversation).
          gespraech.addToolResults(ergebnisse);
          break;
        }

        default: {
          // Der eigene Vertrag - hier ist Vollstaendigkeit Pflicht. Kommt eine
          // fuenfte Art dazu, meldet der Compiler diese Stelle.
          const unbekannt: never = result;
          throw new Error(`Unbekanntes Schrittergebnis: ${String(unbekannt)}`);
        }
      }
    }

    protokoll.ergebnis = AiUsageOutcome.STEP_LIMIT;
    throw new UnprocessableEntityException(
      'Die Frage war zu umfangreich. Bitte fasse sie enger.',
    );
  }

  /** Ein Modellaufruf; Fehler des Anbieters werden zu HTTP-Antworten. */
  private async rufeModellAuf(
    gespraech: ReturnType<LlmClient['startConversation']>,
    timeoutMs: number,
    protokoll: Protokoll,
  ) {
    try {
      return await this.llm.step({
        system: SYSTEM_PROMPT,
        conversation: gespraech,
        tools: this.werkzeuge.map((w) => w.definition),
        maxTokens: MAX_TOKENS_JE_SCHRITT,
        timeoutMs,
      });
    } catch (fehler) {
      if (fehler instanceof LlmFehler) {
        protokoll.ergebnis =
          fehler.art === 'zeitueberschreitung'
            ? AiUsageOutcome.TIMEOUT
            : AiUsageOutcome.ERROR;
        throw alsHttpAusnahme(fehler);
      }
      throw fehler;
    }
  }

  /**
   * Ein Werkzeugaufruf. Unbekannte Werkzeuge und ungueltige Eingaben werden
   * NICHT geworfen, sondern als Ergebnis mit `isError` zurueckgegeben - das
   * Modell kann sich dann selbst berichtigen. Die Schrittgrenze deckelt das.
   *
   * Ein Fehler der Datenbank dagegen wird geworfen: Den kann das Modell nicht
   * beheben, und ihn ans Modell zu schicken, hiesse, interne Meldungen nach
   * aussen zu geben.
   */
  private async fuehreAus(
    aufruf: { id: string; name: string; input: unknown },
    kontext: WerkzeugKontext,
  ): Promise<WerkzeugErgebnis> {
    const werkzeug = this.werkzeuge.find(
      (w) => w.definition.name === aufruf.name,
    );
    if (!werkzeug) {
      return {
        ergebnis: {
          id: aufruf.id,
          content: `Unbekanntes Werkzeug: ${aufruf.name}. Verfügbar: ${this.werkzeuge
            .map((w) => w.definition.name)
            .join(', ')}.`,
          isError: true,
        },
      };
    }
    return werkzeug.fuehreAus(aufruf, kontext);
  }

  private async bucheUndProtokolliere(
    anfrage: AssistentAnfrage,
    beginn: number,
    protokoll: Protokoll,
  ): Promise<void> {
    const dauerMs = this.uhr() - beginn;

    // Nur Zahlen und Werkzeugnamen - weder Frage noch Werkzeugergebnisse
    // (ADR-022, Punkt 8). Ein Log wird laenger aufbewahrt und von mehr
    // Menschen gelesen als die Datenbank.
    this.logger.log(
      `Frage beantwortet: ergebnis=${protokoll.ergebnis} schritte=${protokoll.schritte} ` +
        `tokens=${protokoll.inputTokens}/${protokoll.outputTokens} dauerMs=${dauerMs} ` +
        `werkzeuge=[${protokoll.werkzeuge.join(',')}] vorschlaege=${protokoll.vorschlaege}`,
    );

    try {
      await this.verbrauch.bucheVerbrauch(
        {
          organizationId: anfrage.organizationId,
          userId: anfrage.userId,
          model: this.modell,
          inputTokens: protokoll.inputTokens,
          outputTokens: protokoll.outputTokens,
          steps: protokoll.schritte,
          outcome: protokoll.ergebnis,
        },
        new Date(beginn),
      );
    } catch (fehler) {
      // Die Buchung steht im `finally`. Wuerde sie hier werfen, ersetzte ihr
      // Fehler den eigentlichen - der Nutzer saehe "Interner Serverfehler"
      // statt "zu umfangreich". Also: laut protokollieren, nicht werfen.
      // Der Preis: Diese eine Frage fehlt in der Zaehlung.
      this.logger.error(
        'Verbrauch konnte nicht gebucht werden',
        fehler instanceof Error ? fehler.stack : String(fehler),
      );
    }
  }
}
