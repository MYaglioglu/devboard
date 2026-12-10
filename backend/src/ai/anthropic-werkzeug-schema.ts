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
 *
 * ============================================================================
 * JEDES FELD IST PFLICHT - "NICHTS" HEISST null (10.12.2026)
 * ============================================================================
 * In Produktion kam "Leg an: X, fuer Murat, bis 20.12." fuenfmal ohne Datum
 * an, "Leg an: X, bis 20.12., fuer Murat" mit Datum. Im Schema stand
 * `faelligAm` VOR `zustaendig`, beide optional. Beobachtet (nicht
 * dokumentiert): Im strikten Modus schreibt das Modell die Felder in der
 * Reihenfolge des Schemas. Wer zuerst den Namen schreibt, hat das optionale
 * Datum davor schon uebersprungen - und kommt nicht mehr zurueck.
 *
 * Deshalb steht hier jedes Feld in `required`. Ein Feld, das im Zod-Schema
 * optional ist, muss `null` erlauben (`.nullish()` statt `.optional()`):
 * Dann muss das Modell an JEDEM Feld vorbei und dort "Wert oder null"
 * entscheiden. Ueberspringen geht nicht mehr.
 *
 * Ein optionales Feld OHNE null wird beim Start abgelehnt. Sonst zwaenge das
 * Pflichtfeld das Modell, einen Wert zu erfinden - etwa ein Datum, das der
 * Nutzer nie genannt hat. Verworfen: die Felder umzusortieren. Das verschiebt
 * das Problem nur ("bis 20.12., fuer Murat" verloere dann den Namen).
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

  const properties = istObjekt(json.properties) ? json.properties : {};
  const pflicht = new Set(
    Array.isArray(json.required)
      ? json.required.filter((x): x is string => typeof x === 'string')
      : [],
  );
  for (const [feld, teil] of Object.entries(properties)) {
    if (!pflicht.has(feld) && !erlaubtNull(teil)) {
      throw new Error(
        `Feld "${feld}" ist optional, erlaubt aber kein null. Im strikten Modus .nullish() statt .optional() verwenden.`,
      );
    }
  }

  return {
    ...json,
    type: 'object',
    properties,
    // ALLE Felder, in der Reihenfolge des Schemas - siehe oben.
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

/** Ob ein Teilschema `null` zulaesst: `type: 'null'`, als Liste oder in `anyOf`. */
function erlaubtNull(teil: unknown): boolean {
  if (!istObjekt(teil)) {
    return false;
  }
  if (
    teil.type === 'null' ||
    (Array.isArray(teil.type) && teil.type.includes('null'))
  ) {
    return true;
  }
  return Array.isArray(teil.anyOf) && teil.anyOf.some(erlaubtNull);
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
