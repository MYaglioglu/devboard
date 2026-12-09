import { z } from 'zod';

/**
 * Macht aus einem Zod-Schema ein JSON-Schema, das Anthropic im strikten
 * Werkzeugmodus (`strict: true`) annimmt.
 *
 * ============================================================================
 * WARUM NICHT EINFACH z.toJSONSchema()
 * ============================================================================
 * Der strikte Modus garantiert, dass die Eingabe des Modells zum Schema passt.
 * Dafuer versteht er nur einen Teil von JSON Schema (SDK-Doku, "JSON Schema
 * Limitations"). Was Zod sonst erzeugt, wuerde mit 400 abgelehnt:
 *
 *   - `minLength`, `maxLength`, `minimum`, `maximum`, `multipleOf` und
 *     `pattern` - Zod schreibt etwa fuer `z.iso.date()` ein langes Regex.
 *   - Objekte ohne `required`. Zod laesst es weg, wenn alles optional ist.
 *
 * Diese Angaben werden hier ENTFERNT, nicht uebersetzt. Das ist kein
 * Sicherheitsverlust: Der Service prueft jede Eingabe danach mit dem
 * vollstaendigen Zod-Schema. Die API garantiert die Form, Zod die Feinheiten -
 * dieselben zwei Schichten wie im Lernkapitel (L3).
 *
 * Die Alternative waere `betaZodTool` aus dem SDK, das genau das intern tut.
 * Es gehoert aber zum Tool-Runner (Beta), den DevBoard bewusst nicht benutzt
 * (ADR-022). Und so steht sichtbar da, WAS weggelassen wird.
 *
 * Gilt fuer Anthropic. Ein anderer Anbieter haette andere Grenzen - deshalb
 * steht der Anbieter im Dateinamen.
 */

/** Angaben, die der strikte Modus nicht versteht. Werden auf jeder Ebene entfernt. */
const NICHT_UNTERSTUETZT = new Set([
  '$schema',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'pattern',
  'minItems',
  'maxItems',
]);

export interface WerkzeugSchema {
  type: 'object';
  properties: Record<string, unknown>;
  required: string[];
  additionalProperties: false;
  [schluessel: string]: unknown;
}

export function alsWerkzeugSchema(schema: z.ZodType): WerkzeugSchema {
  const json = bereinige(z.toJSONSchema(schema));

  // Ein Werkzeug bekommt immer ein Objekt mit benannten Feldern. Ein
  // Werkzeug mit nacktem String als Eingabe waere ein Programmierfehler -
  // der soll beim Start auffallen, nicht beim ersten Aufruf des Modells.
  if (!istObjekt(json) || json.type !== 'object') {
    throw new Error(
      'Das Eingabeschema eines Werkzeugs muss ein z.object sein.',
    );
  }

  return {
    ...json,
    type: 'object',
    properties: istObjekt(json.properties) ? json.properties : {},
    required: Array.isArray(json.required)
      ? json.required.filter((x): x is string => typeof x === 'string')
      : [],
    additionalProperties: false,
  };
}

function bereinige(wert: unknown): unknown {
  if (Array.isArray(wert)) {
    return wert.map(bereinige);
  }
  if (!istObjekt(wert)) {
    return wert;
  }

  const ergebnis: Record<string, unknown> = {};
  for (const [schluessel, inhalt] of Object.entries(wert)) {
    if (NICHT_UNTERSTUETZT.has(schluessel)) {
      continue;
    }
    // Innerhalb von `properties` sind die Schluessel FELDNAMEN, keine
    // Schema-Angaben. Ein Feld namens "pattern" darf nicht verschwinden.
    if (schluessel === 'properties' && istObjekt(inhalt)) {
      ergebnis[schluessel] = Object.fromEntries(
        Object.entries(inhalt).map(([feld, teil]) => [feld, bereinige(teil)]),
      );
      continue;
    }
    ergebnis[schluessel] = bereinige(inhalt);
  }

  // Jedes Objekt im Schema, auch verschachtelte, braucht im strikten Modus
  // `additionalProperties: false` und ein `required`.
  if (ergebnis.type === 'object') {
    ergebnis.additionalProperties = false;
    if (!Array.isArray(ergebnis.required)) {
      ergebnis.required = [];
    }
  }
  return ergebnis;
}

function istObjekt(wert: unknown): wert is Record<string, unknown> {
  return typeof wert === 'object' && wert !== null && !Array.isArray(wert);
}
