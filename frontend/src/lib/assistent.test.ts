import { describe, expect, it } from 'vitest';

import { ApiFehler } from './api';
import { fehlertext, vorlageAusVorschlag, type Vorschlag } from './assistent';

const vorschlag = (ueberschreibung: Partial<Vorschlag> = {}): Vorschlag => ({
  title: 'Login bricht ab',
  description: 'Umlaute scheitern.',
  akzeptanzkriterien: [],
  status: 'TODO',
  dueDate: '2026-12-18',
  assigneeId: 'nutzer-1',
  zustaendig: 'Max Muster',
  ...ueberschreibung,
});

describe('vorlageAusVorschlag', () => {
  it('gibt dem Tag die Uhrzeit, die auch ein Klick im Kalender vorgibt', () => {
    // Ohne Zone: Das Feld zeigt, was auf der Uhr des Nutzers stehen soll.
    expect(vorlageAusVorschlag(vorschlag(), 'p1')).toEqual({
      projektId: 'p1',
      title: 'Login bricht ab',
      description: 'Umlaute scheitern.',
      faellig: '2026-12-18T09:00',
      assigneeId: 'nutzer-1',
    });
  });

  it('haengt die Akzeptanzkriterien als Liste an die Beschreibung', () => {
    const vorlage = vorlageAusVorschlag(
      vorschlag({ akzeptanzkriterien: ['Umlaute gehen', 'Test vorhanden'] }),
      'p1',
    );

    expect(vorlage.description).toBe(
      'Umlaute scheitern.\n\nAkzeptanzkriterien:\n- Umlaute gehen\n- Test vorhanden',
    );
  });

  it('macht aus fehlenden Angaben leere Felder, nicht "null"', () => {
    const vorlage = vorlageAusVorschlag(
      vorschlag({
        description: null,
        akzeptanzkriterien: ['Nur das'],
        dueDate: null,
        assigneeId: null,
      }),
      'p1',
    );

    // Ein Formularfeld kennt nur Zeichenketten. `null` wuerde als Text
    // "null" im Feld landen - oder React meldete ein unkontrolliertes Feld.
    expect(vorlage).toMatchObject({
      description: 'Akzeptanzkriterien:\n- Nur das',
      faellig: '',
      assigneeId: '',
    });
  });
});

describe('fehlertext', () => {
  it('zeigt bei einer Grenze mit Grund die Meldung des Servers', () => {
    const fehler = new ApiFehler(
      'Demo auf 3 Fragen begrenzt.',
      429,
      undefined,
      'DEMO_LIMIT',
    );

    expect(fehlertext(fehler)).toBe('Demo auf 3 Fragen begrenzt.');
  });

  it('ersetzt die englische Meldung der Anfragegrenze je IP', () => {
    const fehler = new ApiFehler('ThrottlerException: Too Many Requests', 429);

    expect(fehlertext(fehler)).toBe(
      'Zu viele Fragen in kurzer Zeit. Bitte warte eine Minute.',
    );
  });

  it('zeigt andere Fehler des Servers so, wie er sie meldet', () => {
    expect(
      fehlertext(
        new ApiFehler(
          'Die Frage war zu umfangreich. Bitte fasse sie enger.',
          422,
        ),
      ),
    ).toBe('Die Frage war zu umfangreich. Bitte fasse sie enger.');
  });

  it('erklaert einen Netzwerkfehler, statt "Failed to fetch" zu zeigen', () => {
    expect(fehlertext(new TypeError('Failed to fetch'))).toBe(
      'Der Assistent ist gerade nicht erreichbar. Bitte versuche es später noch einmal.',
    );
  });
});
