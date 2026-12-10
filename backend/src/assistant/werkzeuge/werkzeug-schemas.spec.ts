import { alsWerkzeugSchema } from '../../ai/anthropic-werkzeug-schema';
import { aufgabeVorschlagenSchema } from './aufgabe-vorschlagen';
import { aufgabenSuchenSchema } from './aufgaben-suchen';

// Die E2E-Tests laufen mit dem Fake-Client - der ruft `alsWerkzeugSchema` nie
// auf. Ohne diesen Test fiele ein `.optional()` in einem echten Werkzeug erst
// beim ersten Aufruf in Produktion auf.
describe.each([
  ['aufgabeVorschlagen', aufgabeVorschlagenSchema],
  ['aufgabenSuchen', aufgabenSuchenSchema],
])('Schema von %s fuer den strikten Modus', (_name, schema) => {
  it('macht jedes Feld zur Pflicht, damit das Modell keins ueberspringt', () => {
    const json = alsWerkzeugSchema(schema);

    expect(json.required).toEqual(Object.keys(json.properties));
  });

  it('laesst "nichts" als null zu - in beiden Schichten', () => {
    // Was der strikte Modus jetzt schickt, muss auch Zod annehmen.
    const leer = Object.fromEntries(
      Object.keys(alsWerkzeugSchema(schema).properties).map((f) => [f, null]),
    );
    const mitTitel = 'titel' in leer ? { ...leer, titel: 'Ein Titel' } : leer;

    expect(schema.safeParse(mitTitel).success).toBe(true);
  });
});
