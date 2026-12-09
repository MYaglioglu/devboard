import { z } from 'zod';

import { alsWerkzeugSchema } from './anthropic-werkzeug-schema';

describe('alsWerkzeugSchema', () => {
  it('liefert ein Objekt mit required und additionalProperties: false', () => {
    const schema = alsWerkzeugSchema(
      z.object({ text: z.string(), zustaendig: z.string().optional() }),
    );

    expect(schema.type).toBe('object');
    expect(schema.required).toEqual(['text']);
    expect(schema.additionalProperties).toBe(false);
  });

  it('setzt ein leeres required, wenn alle Felder optional sind', () => {
    // Zod laesst `required` dann weg - der strikte Modus verlangt es aber.
    const schema = alsWerkzeugSchema(z.object({ text: z.string().optional() }));

    expect(schema.required).toEqual([]);
  });

  it('entfernt Angaben, die der strikte Modus nicht versteht', () => {
    const schema = alsWerkzeugSchema(
      z.object({
        titel: z.string().min(3).max(200),
        datum: z.iso.date(),
        anzahl: z.number().int().min(1).max(3),
      }),
    );

    const json = JSON.stringify(schema);
    for (const verboten of [
      '$schema',
      'minLength',
      'maxLength',
      'minimum',
      'maximum',
      'pattern',
    ]) {
      expect(json).not.toContain(`"${verboten}"`);
    }
    // Was unterstuetzt wird, bleibt: das Datumsformat.
    expect(schema.properties.datum).toMatchObject({ format: 'date' });
  });

  it('laesst ein FELD stehen, das wie eine Schema-Angabe heisst', () => {
    // Innerhalb von `properties` sind Schluessel Feldnamen.
    const schema = alsWerkzeugSchema(z.object({ pattern: z.string() }));

    expect(Object.keys(schema.properties)).toEqual(['pattern']);
    expect(schema.required).toEqual(['pattern']);
  });

  it('versieht auch verschachtelte Objekte mit additionalProperties: false', () => {
    const schema = alsWerkzeugSchema(
      z.object({ filter: z.object({ status: z.enum(['TODO', 'DONE']) }) }),
    );

    expect(schema.properties.filter).toMatchObject({
      type: 'object',
      additionalProperties: false,
      required: ['status'],
    });
  });

  it('uebernimmt die Beschreibung eines Feldes', () => {
    // Beschreibungen steuern das Modell - sie duerfen nicht verloren gehen.
    const schema = alsWerkzeugSchema(
      z.object({ text: z.string().describe('Suchbegriff im Titel') }),
    );

    expect(schema.properties.text).toMatchObject({
      description: 'Suchbegriff im Titel',
    });
  });

  it('lehnt ein Schema ab, das kein Objekt ist', () => {
    expect(() => alsWerkzeugSchema(z.string())).toThrow(/z\.object/);
  });
});
