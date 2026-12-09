import type { z } from 'zod';

import type { LlmTool, LlmToolCall, LlmToolResult } from '../ai/llm-client';
import type { Vorschlag } from './vorschlag';

/**
 * Was ein Werkzeug ueber die Anfrage weiss - und zwar NUR vom Server.
 *
 * ============================================================================
 * DIE ZWEITE REGEL AUS ADR-022, IN EINEM TYP
 * ============================================================================
 * "Den Mandanten bestimmt nie das Modell, sondern immer der Server."
 * Organisation und Projekt kommen aus dem Pfad, geprueft vom Guard und vom
 * Service. Kein Werkzeug hat einen Parameter dafuer. Schickt das Modell
 * trotzdem einen, lehnt ihn der Anbieter (`additionalProperties: false`) UND
 * die eigene Pruefung ab - dafuer muss das Schema `z.strictObject` sein, denn
 * `z.object` wuerde fremde Felder still entfernen. Gelesen wird so ein Feld
 * ohnehin nie: Der Kontext kommt aus diesem Typ, nicht aus der Eingabe.
 */
export interface WerkzeugKontext {
  organizationId: string;
  projectId: string;
  /**
   * Der heutige Tag (JJJJ-MM-TT, Europe/Berlin) aus der Uhr der Schleife.
   * Auch "heute" bestimmt der Server: Das Modell kennt das Datum nur, weil es
   * in der Nutzer-Nachricht steht - und koennte sich verrechnen.
   */
  heute: string;
}

/**
 * Was ein Werkzeug liefert - an ZWEI Empfaenger.
 *
 * `inhalt` geht ans Modell. `vorschlag` geht am Modell vorbei an den Nutzer
 * (Scheibe 4). Die Alternative waere ein Sammel-Callback im Kontext: Das
 * Werkzeug riefe `kontext.merke(vorschlag)` auf - ein Seiteneffekt, den man
 * der Signatur nicht ansieht. So steht im Rueckgabetyp, was herauskommt.
 */
export interface WerkzeugAusgabe {
  inhalt: string;
  vorschlag?: Vorschlag;
}

/** Ergebnis eines Aufrufs: was ans Modell geht, und was an den Nutzer. */
export interface WerkzeugErgebnis {
  ergebnis: LlmToolResult;
  vorschlag?: Vorschlag;
}

/** Ein Werkzeug, fertig zum Ausfuehren durch die Schleife. */
export interface Werkzeug {
  /** Die Beschreibung fuer das Modell. */
  readonly definition: LlmTool;
  /**
   * Prueft die Eingabe und fuehrt aus. Wirft NICHT bei ungueltiger Eingabe,
   * sondern liefert ein Ergebnis mit `isError` - das geht zurueck ans Modell.
   */
  fuehreAus(
    aufruf: LlmToolCall,
    kontext: WerkzeugKontext,
  ): Promise<WerkzeugErgebnis>;
}

/**
 * Baut ein Werkzeug aus Schema und Ausfuehrung.
 *
 * ============================================================================
 * WARUM DIE PRUEFUNG HIER STEHT UND NICHT IN JEDEM WERKZEUG
 * ============================================================================
 * Die Eingabe des Modells ist eine Eingabe von aussen - wie ein Request-Body.
 * Der strikte Modus beim Anbieter sagt zu, dass sie dem Schema folgt; das ist
 * die Garantie eines FREMDEN Systems, und Angaben wie `maxLength` kennt er
 * gar nicht (Scheibe 1). Also prueft Zod. Steht die Pruefung in der Huelle,
 * kann ein neues Werkzeug sie nicht vergessen - dieselbe Ueberlegung wie
 * beim globalen Guard statt einer Pruefung je Route.
 *
 * Der Typ von `ausfuehren` folgt aus dem Schema (`z.infer`). Nach der
 * Pruefung ist die Eingabe also kein `unknown` mehr, ohne dass irgendwo ein
 * `as` steht.
 */
export function definiereWerkzeug<S extends z.ZodType>(angaben: {
  name: string;
  beschreibung: string;
  schema: S;
  ausfuehren: (
    eingabe: z.infer<S>,
    kontext: WerkzeugKontext,
  ) => Promise<WerkzeugAusgabe>;
}): Werkzeug {
  return {
    definition: {
      name: angaben.name,
      description: angaben.beschreibung,
      inputSchema: angaben.schema,
    },
    async fuehreAus(aufruf, kontext) {
      const geprueft = angaben.schema.safeParse(aufruf.input);
      if (!geprueft.success) {
        // Die Meldung ist fuer das MODELL geschrieben: Es soll erkennen, was
        // falsch war, und den Aufruf berichtigen. Das ist der
        // Selbstkorrektur-Mechanismus jeder Agent-Runtime - die
        // Schrittgrenze deckelt ihn.
        const probleme = geprueft.error.issues
          .map((p) => `${p.path.join('.') || '(Eingabe)'}: ${p.message}`)
          .join('; ');
        return {
          ergebnis: {
            id: aufruf.id,
            content: `Ungültige Eingabe für ${angaben.name}: ${probleme}`,
            isError: true,
          },
        };
      }
      const { inhalt, vorschlag } = await angaben.ausfuehren(
        geprueft.data,
        kontext,
      );
      return {
        ergebnis: { id: aufruf.id, content: inhalt },
        ...(vorschlag && { vorschlag }),
      };
    },
  };
}
