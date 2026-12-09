import type {
  LlmClient,
  LlmConversation,
  LlmStepArgs,
  LlmToolResult,
  LlmTurnResult,
  LlmUsage,
} from './llm-client';

/**
 * Ein Schauspieler fuer Tests: spielt ein Drehbuch ab, statt ein Modell zu
 * fragen.
 *
 *     new FakeLlmClient([
 *       { result: { kind: 'tool_calls', calls: [{ id: 'a', name: 'aufgabenSuchen', input: {} }] } },
 *       { result: { kind: 'final', text: 'Drei Aufgaben sind faellig.' } },
 *     ])
 *
 * Warum kein echtes Modell in Tests: langsam, kostet Geld, und dieselbe Frage
 * kann verschiedene Antworten liefern. Ein Test, der mal gruen und mal rot ist,
 * prueft nichts. Mit dem Drehbuch ist jeder Fall reproduzierbar - auch der,
 * den ein echtes Modell selten zeigt: Unsinn in den Parametern, Ablehnung,
 * abgeschnittene Antwort, Zeitueberschreitung.
 *
 * Der Fake merkt sich, was er bei jedem Schritt GESEHEN hat. Darauf baut der
 * wichtigste Test aus Scheibe 3: Eine Aufgabe einer fremden Organisation darf
 * in keinem Werkzeugergebnis auftauchen, das beim Modell ankommt.
 */
export type DrehbuchSchritt =
  { result: LlmTurnResult; usage?: LlmUsage } | { fehler: Error };

export interface AufgezeichneterAufruf {
  system: string;
  werkzeuge: string[];
  maxTokens: number;
  timeoutMs: number;
  /** Alle Werkzeugergebnisse, die bis zu diesem Schritt im Verlauf standen. */
  werkzeugergebnisse: LlmToolResult[];
}

export class FakeConversation implements LlmConversation {
  readonly werkzeugergebnisse: LlmToolResult[] = [];

  constructor(readonly userMessage: string) {}

  addToolResults(results: LlmToolResult[]): void {
    this.werkzeugergebnisse.push(...results);
  }
}

const STANDARD_VERBRAUCH: LlmUsage = { inputTokens: 100, outputTokens: 20 };

export class FakeLlmClient implements LlmClient {
  readonly aufrufe: AufgezeichneterAufruf[] = [];
  readonly gespraeche: FakeConversation[] = [];
  private naechster = 0;

  constructor(private readonly drehbuch: DrehbuchSchritt[]) {}

  isEnabled(): boolean {
    return true;
  }

  startConversation(userMessage: string): FakeConversation {
    const gespraech = new FakeConversation(userMessage);
    // Gemerkt, damit ein Test pruefen kann, WAS ans Modell gegangen waere -
    // etwa das heutige Datum in der Nutzer-Nachricht.
    this.gespraeche.push(gespraech);
    return gespraech;
  }

  step(args: LlmStepArgs): Promise<{ result: LlmTurnResult; usage: LlmUsage }> {
    if (!(args.conversation instanceof FakeConversation)) {
      throw new Error('FakeLlmClient braucht eine FakeConversation.');
    }

    this.aufrufe.push({
      system: args.system,
      werkzeuge: args.tools.map((t) => t.name),
      maxTokens: args.maxTokens,
      timeoutMs: args.timeoutMs,
      // Kopie: Der Verlauf waechst weiter, die Aufzeichnung soll den Stand
      // DIESES Schritts zeigen.
      werkzeugergebnisse: [...args.conversation.werkzeugergebnisse],
    });

    const schritt = this.drehbuch[this.naechster++];
    // Ein Drehbuch, das zu frueh endet, ist ein Fehler im TEST - laut melden,
    // statt eine erfundene Antwort zu liefern, die den Test zufaellig gruen
    // macht.
    if (!schritt) {
      return Promise.reject(
        new Error(`Drehbuch zu Ende nach ${this.drehbuch.length} Schritten`),
      );
    }
    if ('fehler' in schritt) {
      return Promise.reject(schritt.fehler);
    }
    return Promise.resolve({
      result: schritt.result,
      usage: schritt.usage ?? STANDARD_VERBRAUCH,
    });
  }
}
