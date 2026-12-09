import {
  BadGatewayException,
  GatewayTimeoutException,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';

/**
 * Was beim Anbieter schiefgehen kann - in DevBoards eigenen Worten.
 *
 * ============================================================================
 * WARUM EIGENE FEHLER UND NICHT DIREKT HTTP-AUSNAHMEN
 * ============================================================================
 * Der Client kennt kein HTTP: Er koennte genauso aus einem naechtlichen Job
 * aufgerufen werden, wo es keine Antwort mit Statuscode gibt. Welcher Status
 * nach aussen geht, entscheidet `alsHttpAusnahme()` - an genau einer Stelle.
 *
 * Und der Service soll nicht `Anthropic.RateLimitError` kennen muessen. Sonst
 * steckten die Fehlerklassen eines Anbieters im anbieterneutralen Teil.
 */
export type LlmFehlerArt =
  /** Kein oder ein ungueltiger Key. Unser Problem, nicht das des Nutzers. */
  | 'nicht_konfiguriert'
  /**
   * Guthaben leer oder Ausgabenlimit beim Anbieter erreicht. Das ist die
   * Notbremse aus ADR-022 - sie hat gegriffen, es ist kein Stoerfall.
   */
  | 'budget_erschoepft'
  /** Der Anbieter ist ueberlastet oder bremst uns (auch nach seiner Wiederholung). */
  | 'ausgelastet'
  /** Keine Antwort innerhalb der Frist. */
  | 'zeitueberschreitung'
  /** Keine Verbindung zustande gekommen. */
  | 'nicht_erreichbar'
  /** Alles andere, was der Anbieter mit einem Fehler beantwortet. */
  | 'anbieterfehler';

export class LlmFehler extends Error {
  constructor(
    readonly art: LlmFehlerArt,
    options?: { cause?: unknown },
  ) {
    super(`LLM-Aufruf fehlgeschlagen: ${art}`, options);
    this.name = 'LlmFehler';
  }
}

/**
 * Bildet einen LlmFehler auf die Antwort an den Browser ab.
 *
 * Bewusst KEIN 429 fuer `ausgelastet`: 429 heisst im Frontend "DEIN Kontingent
 * ist aufgebraucht" (Scheibe 2, Demo-Hinweis). Bremst der Anbieter uns, ist
 * das nicht die Schuld des Nutzers - dann waere der Demo-Hinweis eine falsche
 * Auskunft. Deshalb 503: der Dienst ist gerade nicht verfuegbar.
 *
 * `nicht_konfiguriert` und `budget_erschoepft` bekommen dieselbe Meldung.
 * Ob ein Key fehlt oder das Guthaben leer ist, geht den Besucher nichts an -
 * das steht im Log, nicht in der Antwort.
 */
export function alsHttpAusnahme(fehler: LlmFehler): HttpException {
  switch (fehler.art) {
    case 'nicht_konfiguriert':
    case 'budget_erschoepft':
      return new ServiceUnavailableException(
        'Der Assistent ist zurzeit nicht verfügbar.',
      );
    case 'ausgelastet':
      return new ServiceUnavailableException(
        'Der Assistent ist gerade ausgelastet. Bitte versuche es gleich noch einmal.',
      );
    case 'zeitueberschreitung':
      return new GatewayTimeoutException(
        'Der Assistent hat zu lange gebraucht. Bitte versuche es noch einmal.',
      );
    case 'nicht_erreichbar':
    case 'anbieterfehler':
      return new BadGatewayException(
        'Der Assistent hat gerade ein Problem. Bitte versuche es später noch einmal.',
      );
    default: {
      // Wir ERZEUGEN diese Abbildung selbst - also pruefen wir auf
      // Vollstaendigkeit. Kommt eine neue Art dazu, meldet der Compiler hier
      // die fehlende Zeile (Regel aus Sprint 4).
      const unbekannt: never = fehler.art;
      throw new Error(`Unbekannte LlmFehlerArt: ${String(unbekannt)}`);
    }
  }
}
