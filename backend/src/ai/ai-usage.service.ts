import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.schema';
import { AiFeature, AiUsageOutcome } from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Maschinenlesbarer Grund im 429. Das Frontend entscheidet daran, welchen
 * Hinweis es zeigt - nicht am Wortlaut der Meldung, der sich aendern darf.
 */
export type GrenzGrund = 'GLOBAL_LIMIT' | 'DEMO_LIMIT' | 'ORG_LIMIT';

/**
 * Antwort, wenn eine Grenze erreicht ist.
 *
 * Eine eigene Klasse statt `new HttpException(...)` an drei Stellen: So steht
 * die Form der Antwort einmal fest, und Tests koennen auf `grund` pruefen.
 * Der globale Filter reicht ein Objekt als Antwort unveraendert durch.
 */
export class GrenzeErreicht extends HttpException {
  constructor(
    readonly grund: GrenzGrund,
    meldung: string,
  ) {
    super(
      { statusCode: HttpStatus.TOO_MANY_REQUESTS, message: meldung, grund },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

/** Was nach einer Frage gebucht wird - Summen ueber alle Schritte. */
export interface Verbrauch {
  organizationId: string;
  userId: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  steps: number;
  outcome: AiUsageOutcome;
}

/** Fuer die Anzeige im Frontend: nur bei Demo-Organisationen gesetzt. */
export interface DemoKontingent {
  verbleibend: number;
  gesamt: number;
}

/**
 * Anfang dieses und Anfang des naechsten Monats, in UTC.
 *
 * WARUM UTC und nicht Europe/Berlin: Der Monat ist hier eine
 * Abrechnungsgrenze, keine Anzeige. Auch die Ausgabenlimits beim Anbieter
 * laufen in UTC. Eine Zeitzone mit Sommerzeit braechte zweimal im Jahr eine
 * Stunde, die in keinen oder in zwei Monate faellt - fuer eine Grenze, die
 * niemand minutengenau sieht, ein Fehler ohne Nutzen.
 *
 * Als reine Funktion exportiert: Der Jahreswechsel laesst sich so ohne
 * Datenbank pruefen.
 */
export function monatsgrenzenUtc(jetzt: Date): { von: Date; bis: Date } {
  const jahr = jetzt.getUTCFullYear();
  const monat = jetzt.getUTCMonth();
  return {
    von: new Date(Date.UTC(jahr, monat, 1)),
    // Monat 12 wird von Date.UTC selbst zum Januar des Folgejahres - kein
    // Sonderfall im eigenen Code, den man vergessen koennte.
    bis: new Date(Date.UTC(jahr, monat + 1, 1)),
  };
}

/**
 * Zaehlt den Verbrauch des Board-Assistenten und prueft die Grenzen aus
 * ADR-022.
 *
 * ============================================================================
 * PRUEFEN VORHER, BUCHEN NACHHER - UND WAS DAS ERLAUBT
 * ============================================================================
 * Wie viele Tokens eine Frage kostet, steht erst nach der Frage fest. Also
 * wird vorher geprueft und nachher gebucht. Zwei gleichzeitige Fragen koennen
 * damit beide durch die Pruefung kommen und eine Grenze um je eine Frage
 * ueberschreiten.
 *
 * Die Alternative waere eine Reservierung: vor der Frage eine Zeile mit dem
 * schlimmsten Fall anlegen, danach berichtigen. Das schliesst die Luecke,
 * kostet aber einen zweiten Schreibzugriff je Frage und Aufraeumarbeit fuer
 * Reservierungen, deren Frage abgestuerzt ist. Bei einem Schaden von
 * Bruchteilen eines Cents nicht verhaeltnismaessig - dieselbe Abwaegung wie
 * beim optimistischen Sperren (ADR-010). Die harte Grenze liegt ohnehin beim
 * Anbieter.
 */
@Injectable()
export class AiUsageService {
  private readonly globaleGrenze: number;
  private readonly demoGrenze: number;
  private readonly tokenGrenzeJeOrganisation: number;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService<Env, true>,
  ) {
    this.globaleGrenze = config.get('AI_MONTHLY_QUESTION_LIMIT_GLOBAL', {
      infer: true,
    });
    this.demoGrenze = config.get('AI_DEMO_QUESTION_LIMIT', { infer: true });
    this.tokenGrenzeJeOrganisation = config.get(
      'AI_MONTHLY_TOKEN_LIMIT_PER_ORG',
      { infer: true },
    );
  }

  /**
   * Wirft `GrenzeErreicht`, wenn die Frage nicht mehr gestellt werden darf.
   *
   * Die Reihenfolge ist Absicht: Die globale Grenze zuerst, weil sie den
   * Betreiber schuetzt und fuer alle gleich gilt. Danach die Grenze der
   * Organisation - Demo ODER Tokens, nie beides.
   *
   * `jetzt` ist ein Parameter, damit Tests einen Monat HERSTELLEN koennen,
   * statt vom Kalendertag des Testlaufs abzuhaengen (wie in DemoService).
   */
  async pruefeGrenzen(
    organizationId: string,
    jetzt: Date = new Date(),
  ): Promise<void> {
    const { von, bis } = monatsgrenzenUtc(jetzt);

    // Global zaehlen ALLE Zeilen des Monats - auch die, deren Organisation
    // inzwischen geloescht ist (organizationId NULL, siehe schema.prisma).
    const diesenMonatGlobal = await this.prisma.aiUsage.count({
      where: { createdAt: { gte: von, lt: bis } },
    });
    if (diesenMonatGlobal >= this.globaleGrenze) {
      throw new GrenzeErreicht(
        'GLOBAL_LIMIT',
        'Der Assistent hat sein Kontingent für diesen Monat erreicht. Alles andere kannst du weiter ausprobieren.',
      );
    }

    // Die Organisation wird hier nur nach `isDemo` gefragt. Dass der Nutzer
    // Mitglied ist, hat der Guard vorher entschieden.
    const organisation = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { isDemo: true },
    });

    if (organisation.isDemo) {
      // Demo zaehlt FRAGEN und INSGESAMT, nicht je Monat: Eine
      // Demo-Organisation lebt ohnehin nur Stunden (ADR-020), und ein
      // Besucher versteht "10 Fragen", aber keine Tokens.
      const bisher = await this.prisma.aiUsage.count({
        where: { organizationId },
      });
      if (bisher >= this.demoGrenze) {
        throw new GrenzeErreicht(
          'DEMO_LIMIT',
          `Das ist ein Demoprojekt – der Assistent ist hier auf ${this.demoGrenze} Fragen begrenzt. Alles andere kannst du weiter ausprobieren.`,
        );
      }
      return;
    }

    // Die eigentliche Verbrauchsmessung: Tokens dieser Organisation in
    // diesem Monat, Eingabe und Ausgabe zusammen.
    //
    // Zusammengezaehlt, obwohl Ausgabe-Tokens beim Anbieter das Fuenffache
    // kosten: Die Grenze soll fuer den Mandanten nachvollziehbar sein
    // ("500.000 Tokens"), nicht die Preisliste nachbilden. Wer Geld
    // abrechnen will, rechnet aus denselben Zeilen - beide Summen sind
    // getrennt gespeichert.
    const summe = await this.prisma.aiUsage.aggregate({
      where: { organizationId, createdAt: { gte: von, lt: bis } },
      _sum: { inputTokens: true, outputTokens: true },
    });
    // `_sum` ist NULL, wenn es keine Zeile gibt - nicht 0.
    const verbraucht =
      (summe._sum.inputTokens ?? 0) + (summe._sum.outputTokens ?? 0);
    if (verbraucht >= this.tokenGrenzeJeOrganisation) {
      throw new GrenzeErreicht(
        'ORG_LIMIT',
        'Deine Organisation hat das Kontingent des Assistenten für diesen Monat aufgebraucht.',
      );
    }
  }

  /**
   * Bucht eine Frage. Wird auch bei Abbruch aufgerufen (Scheibe 3, im
   * `finally` der Schleife) - mit dem bis dahin Verbrauchten.
   *
   * `createdAt` wird aus `jetzt` gesetzt und nicht der Datenbank ueberlassen:
   * Pruefung und Buchung muessen auf DERSELBEN Uhr laufen, sonst koennte ein
   * Test einen Monat pruefen und in einen anderen buchen.
   */
  async bucheVerbrauch(
    verbrauch: Verbrauch,
    jetzt: Date = new Date(),
  ): Promise<void> {
    await this.prisma.aiUsage.create({
      data: {
        ...verbrauch,
        feature: AiFeature.BOARD_ASSISTANT,
        createdAt: jetzt,
      },
    });
  }

  /**
   * Fuer die Anzeige "noch 2 von 10 Fragen". `null` bei normalen
   * Organisationen - deren Token-Grenze wird bewusst nicht angezeigt, weil
   * ein Besucher mit Tokens nichts anfangen kann.
   */
  async demoKontingent(organizationId: string): Promise<DemoKontingent | null> {
    const organisation = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { isDemo: true },
    });
    if (!organisation.isDemo) {
      return null;
    }

    const bisher = await this.prisma.aiUsage.count({
      where: { organizationId },
    });
    return {
      // Nie negativ: Durch die erlaubte Ueberschreitung (siehe oben) kann
      // `bisher` groesser sein als die Grenze.
      verbleibend: Math.max(0, this.demoGrenze - bisher),
      gesamt: this.demoGrenze,
    };
  }
}
