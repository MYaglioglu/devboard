import { LlmFehler } from './llm-fehler';
import type {
  LlmClient,
  LlmConversation,
  LlmTurnResult,
  LlmUsage,
} from './llm-client';

/**
 * Der Client fuer "kein Key konfiguriert" - das Null-Objekt-Muster.
 *
 * Statt an jeder Stelle `if (key)` zu pruefen, gibt es ein Objekt, das "aus"
 * bedeutet. Die Anwendung startet ohne Key ganz normal; nur der Assistent
 * antwortet mit 503, und das Frontend blendet das Feld aus.
 *
 * Wichtig: Wer trotzdem `step()` aufruft, bekommt einen Fehler, keine leere
 * Antwort. Ein ausgeschalteter Dienst, der still "nichts gefunden" liefert,
 * saehe aus wie ein funktionierender (fail closed).
 */
export class DisabledLlmClient implements LlmClient {
  isEnabled(): boolean {
    return false;
  }

  startConversation(): LlmConversation {
    throw new LlmFehler('nicht_konfiguriert');
  }

  step(): Promise<{ result: LlmTurnResult; usage: LlmUsage }> {
    return Promise.reject(new LlmFehler('nicht_konfiguriert'));
  }
}
