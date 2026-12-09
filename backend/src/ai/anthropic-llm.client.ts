import { Logger } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';

import { alsWerkzeugSchema } from './anthropic-werkzeug-schema';
import { LlmFehler } from './llm-fehler';
import type {
  LlmClient,
  LlmConversation,
  LlmStepArgs,
  LlmToolCall,
  LlmToolResult,
  LlmTurnResult,
  LlmUsage,
} from './llm-client';

/**
 * Der Teil des SDK, den dieser Client wirklich braucht: `messages.create`.
 *
 * Warum ein eigenes kleines Interface statt der ganzen `Anthropic`-Klasse:
 * Im Test reicht dann ein Objekt mit einer einzigen `jest.fn()`. Die echte
 * Klasse nachzubauen hiesse, hundert Methoden zu faelschen, von denen keine
 * gebraucht wird.
 */
export interface AnthropicNachrichten {
  create(
    params: Anthropic.MessageCreateParamsNonStreaming,
    options?: { timeout?: number },
  ): Promise<Anthropic.Message>;
}

/**
 * Der Verlauf in Anthropics Format.
 *
 * Hier steht, was der Service nicht wissen soll: dass die Antwort des Modells
 * als `assistant`-Nachricht mit ALLEN Bloecken zurueckgeht und Werkzeug-
 * ergebnisse als `user`-Nachricht mit `tool_result`-Bloecken.
 */
export class AnthropicConversation implements LlmConversation {
  readonly messages: Anthropic.MessageParam[];

  constructor(userMessage: string) {
    this.messages = [{ role: 'user', content: userMessage }];
  }

  /**
   * Die Antwort des Modells VOLLSTAENDIG uebernehmen, nicht nur den Text.
   *
   * `content` enthaelt auch Denkbloecke. Haiku 5.5 denkt standardmaessig, und
   * diese Bloecke muessen im naechsten Schritt unveraendert zurueck (SDK-Doku,
   * "preserved thinking"). Wer nur den Text weitergibt, schickt einen anderen
   * Verlauf als den, auf den das Modell geantwortet hat.
   */
  haengeAntwortAn(content: Anthropic.ContentBlock[]): void {
    this.messages.push({ role: 'assistant', content });
  }

  addToolResults(results: LlmToolResult[]): void {
    // Die API verlangt zu JEDEM tool_use genau ein tool_result - und zwar in
    // EINER Nachricht. Fehlt eines, antwortet sie mit 400. Das wuerde erst
    // beim naechsten Aufruf auffallen und dann wie ein Anbieterfehler
    // aussehen. Deshalb hier pruefen, wo der Fehler entsteht.
    const erwartet = offeneWerkzeugaufrufe(this.messages.at(-1));
    const geliefert = results.map((r) => r.id);
    const passt =
      erwartet.length === geliefert.length &&
      erwartet.every((id) => geliefert.includes(id));
    if (!passt) {
      throw new Error(
        `Werkzeugergebnisse passen nicht zu den Aufrufen: erwartet [${erwartet.join(', ')}], bekommen [${geliefert.join(', ')}]`,
      );
    }

    this.messages.push({
      role: 'user',
      content: results.map((r): Anthropic.ToolResultBlockParam => ({
        type: 'tool_result',
        tool_use_id: r.id,
        content: r.content,
        is_error: r.isError ?? false,
      })),
    });
  }
}

function offeneWerkzeugaufrufe(
  nachricht: Anthropic.MessageParam | undefined,
): string[] {
  if (!nachricht || nachricht.role !== 'assistant') return [];
  if (typeof nachricht.content === 'string') return [];
  return nachricht.content
    .filter((b) => b.type === 'tool_use')
    .map((b) => b.id);
}

export class AnthropicLlmClient implements LlmClient {
  private readonly logger = new Logger(AnthropicLlmClient.name);

  constructor(
    private readonly nachrichten: AnthropicNachrichten,
    private readonly model: string,
  ) {}

  isEnabled(): boolean {
    return true;
  }

  startConversation(userMessage: string): AnthropicConversation {
    return new AnthropicConversation(userMessage);
  }

  async step(
    args: LlmStepArgs,
  ): Promise<{ result: LlmTurnResult; usage: LlmUsage }> {
    // Ein Verlauf eines anderen Anbieters (oder des Fakes) haette hier nichts
    // verloren. Das ist ein Programmierfehler, kein Fall fuer den Nutzer.
    if (!(args.conversation instanceof AnthropicConversation)) {
      throw new Error('AnthropicLlmClient braucht eine AnthropicConversation.');
    }
    const verlauf = args.conversation;

    let antwort: Anthropic.Message;
    try {
      antwort = await this.nachrichten.create(
        {
          model: this.model,
          max_tokens: args.maxTokens,
          system: args.system,
          // Eine KOPIE, nicht das Array selbst: Direkt nach dem Aufruf haengt
          // `haengeAntwortAn` an genau dieses Array an. Mit der Referenz
          // haette, wer den Aufruf spaeter ansieht (Test, Protokoll,
          // Wiederholung), einen Verlauf vor sich, der so nie gesendet wurde.
          // Gefunden von einem roten Test, nicht vom Nachdenken.
          messages: [...verlauf.messages],
          tools: args.tools.length
            ? args.tools.map((t): Anthropic.Tool => ({
                name: t.name,
                description: t.description,
                input_schema: alsWerkzeugSchema(t.inputSchema),
                // Die API garantiert, dass die Eingabe zum Schema passt.
                // Der Service prueft trotzdem mit Zod - eine Garantie eines
                // fremden Systems ersetzt keine eigene Pruefung.
                strict: true,
              }))
            : undefined,
          // tool_choice bleibt beim Standard `auto`: Das Modell entscheidet, ob
          // es ein Werkzeug braucht. Gesteuert wird ueber die Beschreibungen.
          //
          // `thinking` fehlt bewusst: Haiku 5.5 denkt standardmaessig
          // (adaptiv), abschalten geht nur eingeschraenkt. Die Tiefe steuert
          // `effort`. `low` reicht fuer einfache Werkzeugarbeit und spart
          // Denk-Tokens - die als AUSGABE abgerechnet werden.
          output_config: { effort: 'low' },
        },
        // Timeout je Aufruf, in MILLISEKUNDEN (TypeScript-SDK). So kann die
        // Schleife jedem Schritt nur noch die Restfrist mitgeben.
        { timeout: args.timeoutMs },
      );
    } catch (fehler) {
      throw this.uebersetze(fehler);
    }

    verlauf.haengeAntwortAn(antwort.content);

    return {
      result: this.bildeAb(antwort),
      usage: {
        // Mit Prompt-Caching zaehlt die API gecachte Eingabe getrennt.
        // DevBoard cacht (noch) nicht; mitgezaehlt wird trotzdem, damit eine
        // spaetere Aenderung die Buchung nicht still zu niedrig macht.
        inputTokens:
          antwort.usage.input_tokens +
          (antwort.usage.cache_creation_input_tokens ?? 0) +
          (antwort.usage.cache_read_input_tokens ?? 0),
        outputTokens: antwort.usage.output_tokens,
      },
    };
  }

  /**
   * `stop_reason` ZUERST, dann der Inhalt.
   *
   * Ein bei `max_tokens` abgeschnittener Werkzeugaufruf kann gueltig aussehen.
   * Wer `content` liest, ohne den Grund zu pruefen, fuehrt ihn aus.
   */
  private bildeAb(antwort: Anthropic.Message): LlmTurnResult {
    switch (antwort.stop_reason) {
      case 'end_turn':
        return {
          kind: 'final',
          // `content` ist eine Liste verschiedener Bloecke. Nur die Textbloecke
          // gehoeren in die Antwort - Denkbloecke nicht.
          text: antwort.content
            .filter((b) => b.type === 'text')
            .map((b) => b.text)
            .join('')
            .trim(),
        };
      case 'tool_use':
        return {
          kind: 'tool_calls',
          calls: antwort.content
            .filter((b) => b.type === 'tool_use')
            .map((b): LlmToolCall => ({
              id: b.id,
              name: b.name,
              input: b.input,
            })),
        };
      case 'refusal':
        return { kind: 'refused' };
      case 'max_tokens':
        return { kind: 'incomplete' };
      default:
        // Hier EMPFANGEN wir Werte eines fremden Systems - also kein `never`.
        // `stop_sequence` (wir setzen keine), `pause_turn` (nur bei Server-
        // Werkzeugen, die wir nicht nutzen) und jeder kuenftige neue Wert
        // landen hier. Ein neuer Wert darf die Anwendung nicht zum Absturz
        // bringen (Regel aus Sprint 4).
        this.logger.warn(
          `Unerwarteter stop_reason: ${String(antwort.stop_reason)}`,
        );
        return { kind: 'incomplete' };
    }
  }

  /**
   * SDK-Fehler in eigene uebersetzen - nach KLASSE, nie nach Fehlertext.
   *
   * Reihenfolge: von speziell nach allgemein. Die Klassen erben voneinander
   * (APIConnectionTimeoutError -> APIConnectionError -> APIError); stuende
   * die allgemeine zuerst, kaeme die spezielle nie an die Reihe.
   *
   * Keine eigene Wiederholung: Das SDK wiederholt Netz- und Serverfehler
   * selbst (`maxRetries`, gesetzt im AiModule). Was hier ankommt, ist schon
   * nach seiner Wiederholung gescheitert.
   *
   * Geloggt werden Status, Typ, Code und Request-ID - nie Inhalte. Die
   * Request-ID reicht, um einen Fall beim Anbieter nachzufragen.
   */
  private uebersetze(fehler: unknown): unknown {
    if (fehler instanceof Anthropic.APIConnectionTimeoutError) {
      return new LlmFehler('zeitueberschreitung', { cause: fehler });
    }
    if (fehler instanceof Anthropic.APIConnectionError) {
      return new LlmFehler('nicht_erreichbar', { cause: fehler });
    }
    if (!(fehler instanceof Anthropic.APIError)) {
      // Kein Fehler des Anbieters, sondern unserer. Unveraendert weiter,
      // damit er nicht als "Anbieter hat ein Problem" getarnt wird.
      return fehler;
    }

    const protokoll = `status=${String(fehler.status)} type=${String(fehler.type)} code=${String(fehler.errorCode)} request=${String(fehler.requestID)}`;

    if (
      fehler instanceof Anthropic.AuthenticationError ||
      fehler instanceof Anthropic.PermissionDeniedError
    ) {
      this.logger.error(
        `Anthropic-Key ungueltig oder ohne Berechtigung (${protokoll})`,
      );
      return new LlmFehler('nicht_konfiguriert', { cause: fehler });
    }
    // 402: Guthaben aufgebraucht. 429 mit diesem Code: Ausgabenlimit erreicht.
    // Beides ist die Notbremse beim Anbieter, kein Stau - deshalb vor dem
    // allgemeinen RateLimitError geprueft.
    if (
      fehler instanceof Anthropic.PaymentRequiredError ||
      (fehler instanceof Anthropic.RateLimitError &&
        fehler.errorCode === 'enforced_spend_limit_reached')
    ) {
      this.logger.error(`Budget beim Anbieter erschoepft (${protokoll})`);
      return new LlmFehler('budget_erschoepft', { cause: fehler });
    }
    if (
      fehler instanceof Anthropic.RateLimitError ||
      fehler instanceof Anthropic.OverloadedError
    ) {
      this.logger.warn(`Anbieter ausgelastet (${protokoll})`);
      return new LlmFehler('ausgelastet', { cause: fehler });
    }
    if (fehler instanceof Anthropic.GatewayTimeoutError) {
      return new LlmFehler('zeitueberschreitung', { cause: fehler });
    }

    // Ein 400 heisst meist: WIR haben etwas Ungueltiges geschickt (Schema,
    // Verlauf). Deshalb als Fehler geloggt, nicht als Warnung.
    this.logger.error(`Anbieter antwortet mit Fehler (${protokoll})`);
    return new LlmFehler('anbieterfehler', { cause: fehler });
  }
}
