import type { z } from 'zod';

/**
 * Der anbieterneutrale Vertrag zwischen DevBoard und einem Sprachmodell
 * (ADR-022, Entscheidung 5).
 *
 * ============================================================================
 * WARUM EIN EIGENER VERTRAG STATT DIREKT DAS SDK
 * ============================================================================
 * Der Service, der spaeter die Agent-Schleife faehrt (Scheibe 3), soll nicht
 * wissen, mit wem er spricht. Er kennt nur diese Datei. Das bringt drei Dinge:
 *
 *   1. Tests laufen gegen den FakeLlmClient - kein Netz, kein Geld, jeder Fall
 *      reproduzierbar, auch "das Modell schickt Unsinn".
 *   2. Ohne Key gibt es einen DisabledLlmClient statt `if (key)` an jeder
 *      Stelle (Null-Objekt-Muster).
 *   3. Ein zweiter Anbieter waere eine weitere Klasse. Gebaut ist nur einer -
 *      das ist eine Moeglichkeit, keine erledigte Arbeit.
 *
 * Die Alternative waere, das SDK direkt im Service zu benutzen. Fuer EINEN
 * Aufruf ist das legitim und weniger Code. Fuer eine Schleife mit Werkzeugen
 * wuerden dann Anthropic-Typen (Bloecke, stop_reason) durch den ganzen
 * Service wandern - und jeder Test muesste das SDK nachbauen.
 */

/** Ein Werkzeug, das dem Modell angeboten wird. */
export interface LlmTool {
  /** Name, unter dem das Modell das Werkzeug anfordert. */
  name: string;
  /** Wann und wofuer das Modell das Werkzeug benutzen soll - die eigentliche Steuerung. */
  description: string;
  /**
   * Zod-Schema der Eingabe. Daraus entsteht das JSON-Schema fuer den Anbieter,
   * UND damit prueft der Service die Eingabe, bevor das Werkzeug laeuft.
   * Eine Quelle fuer beides - zwei getrennt gepflegte Schemas drifteten
   * auseinander.
   */
  inputSchema: z.ZodType;
}

/** Ein Werkzeugaufruf, um den das Modell bittet. Ausgefuehrt wird er von uns. */
export interface LlmToolCall {
  /** Ordnet das Ergebnis dem Aufruf zu. Muss unveraendert zurueckgegeben werden. */
  id: string;
  name: string;
  /**
   * `unknown`, nicht der Typ des Schemas: Was das Modell schickt, ist eine
   * Eingabe von aussen. Erst die Zod-Pruefung im Service macht daraus einen
   * bekannten Typ - auch wenn der Anbieter `strict` verspricht.
   */
  input: unknown;
}

/** Das Ergebnis eines Werkzeugs, wie es ans Modell zurueckgeht. */
export interface LlmToolResult {
  /** Die `id` des zugehoerigen LlmToolCall. */
  id: string;
  /** Text fuer das Modell. Bei einem Fehler: eine Meldung, aus der es lernen kann. */
  content: string;
  /**
   * Fehler werden nicht verschwiegen, sondern als Ergebnis zurueckgegeben.
   * So kann das Modell es im naechsten Schritt richtig versuchen - das ist
   * die "Selbstkorrektur" einer Agent-Schleife.
   */
  isError?: boolean;
}

/**
 * Das Ergebnis EINES Modellaufrufs, auf vier Faelle reduziert.
 *
 * Anbieter kennen mehr Abbruchgruende (bei Anthropic etwa `stop_sequence`,
 * `pause_turn`). Fuer die Schleife zaehlt nur: fertig, Werkzeug, abgeschnitten,
 * abgelehnt. Diese Abbildung ist eine der Stellen, die ein Gateway fuer jeden
 * Anbieter neu leisten muss.
 */
export type LlmTurnResult =
  | { kind: 'final'; text: string }
  | { kind: 'tool_calls'; calls: LlmToolCall[] }
  /** Abgeschnitten (max_tokens) oder unbekannter Abbruchgrund. */
  | { kind: 'incomplete' }
  /** Das Modell lehnt ab. Ein normaler Ausgang, kein Absturz. */
  | { kind: 'refused' };

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
}

/**
 * Der Gespraechsverlauf - gefuehrt vom Client, nicht vom Service.
 *
 * Warum der Verlauf beim Anbieter liegt: Er hat anbieterspezifische Teile.
 * Bei Anthropic etwa Denkbloecke, die UNVERAENDERT zurueckgeschickt werden
 * muessen, und ein eigenes Format fuer Werkzeugaufrufe und -ergebnisse. Laege
 * der Verlauf im Service, wuesste der Service doch wieder, mit wem er spricht.
 *
 * Der Service sieht nur diese eine Methode. Die Antwort des Modells haengt
 * `step()` selbst an.
 */
export interface LlmConversation {
  /** Haengt die Ergebnisse ALLER Werkzeugaufrufe des letzten Schritts an. */
  addToolResults(results: LlmToolResult[]): void;
}

export interface LlmStepArgs {
  /** Rolle und Regeln. Bei jedem Schritt gleich. */
  system: string;
  conversation: LlmConversation;
  tools: LlmTool[];
  /** Obergrenze fuer die Ausgabe dieses Schritts - und damit eine Kostenobergrenze. */
  maxTokens: number;
  /** Timeout dieses einen Aufrufs. Die Schleife gibt hier ihre Restfrist mit. */
  timeoutMs: number;
}

export interface LlmClient {
  /** `false`, wenn kein Key konfiguriert ist. Der Endpoint antwortet dann mit 503. */
  isEnabled(): boolean;

  /** Beginnt einen Verlauf mit der Nachricht des Nutzers. */
  startConversation(userMessage: string): LlmConversation;

  /**
   * Genau EIN Modellaufruf. Die Schleife gehoert nicht hierher, sondern in den
   * Service - dort stehen Schrittgrenze, Frist und Buchung an einer Stelle.
   *
   * Wirft LlmFehler, wenn der Anbieter nicht antwortet oder ablehnt.
   */
  step(args: LlmStepArgs): Promise<{ result: LlmTurnResult; usage: LlmUsage }>;
}

/**
 * Injection-Token fuer NestJS. Ein Symbol statt der Klasse, weil `LlmClient`
 * ein Interface ist - und Interfaces gibt es zur Laufzeit nicht.
 */
export const LLM_CLIENT = Symbol('LLM_CLIENT');
