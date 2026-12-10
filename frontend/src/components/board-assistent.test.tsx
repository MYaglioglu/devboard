import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BoardAssistent } from './board-assistent';
import { ApiFehler } from '@/lib/api';
import type {
  AssistentAntwort,
  AssistentStatus,
  Vorschlag,
} from '@/lib/assistent';

/**
 * Die zwei Hooks werden ersetzt, die reinen Funktionen (`fehlertext`,
 * `vorlageAusVorschlag`) bleiben echt - sie gehoeren zu dem, was die
 * Komponente zeigt, und haben ihre eigenen Tests in `assistent.test.ts`.
 */
interface FragenZustand {
  mutate: (frage: string) => void;
  isPending: boolean;
  isError: boolean;
  isSuccess: boolean;
  error: unknown;
  data: AssistentAntwort | undefined;
}

const mutate = vi.fn<(frage: string) => void>();
let status: { data: AssistentStatus | undefined };
let fragen: FragenZustand;

vi.mock('@/lib/assistent', async (original) => ({
  ...(await original<typeof import('@/lib/assistent')>()),
  useAssistentStatus: () => status,
  useAssistentFragen: () => fragen,
}));

const ruhe = (): FragenZustand => ({
  mutate,
  isPending: false,
  isError: false,
  isSuccess: false,
  error: null,
  data: undefined,
});

const vorschlag: Vorschlag = {
  title: 'Login bricht bei Umlauten ab',
  description: 'Passwörter mit Umlaut scheitern.',
  akzeptanzkriterien: ['Umlaute funktionieren'],
  status: 'TODO',
  dueDate: '2026-12-18',
  assigneeId: 'nutzer-1',
  zustaendig: 'Max Muster',
};

const beimUebernehmen = vi.fn();
const zeichne = (angelegt: ReadonlySet<Vorschlag> = new Set()) =>
  render(
    <BoardAssistent
      orgId="org-1"
      projektId="p1"
      beimUebernehmen={beimUebernehmen}
      angelegt={angelegt}
    />,
  );

describe('BoardAssistent', () => {
  beforeEach(() => {
    mutate.mockReset();
    beimUebernehmen.mockReset();
    status = { data: { aktiv: true, demo: null } };
    fragen = ruhe();
  });

  describe('sichtbar oder nicht', () => {
    it.each([
      ['der Assistent aus ist', { aktiv: false, demo: null }],
      ['der Status noch laedt', undefined],
    ])('zeigt nichts, wenn %s', (_fall, daten) => {
      status = { data: daten };

      const { container } = zeichne();

      // Ohne Key soll die Seite aussehen wie vor dem Assistenten (Plan:
      // "Feld ausgeblendet"), nicht wie eine Seite mit kaputtem Feld.
      expect(container).toBeEmptyDOMElement();
    });

    it('zeigt das Feld, wenn er an ist', () => {
      zeichne();

      expect(screen.getByLabelText('Deine Frage')).toBeInTheDocument();
      expect(screen.queryByText(/Demo:/)).not.toBeInTheDocument();
    });
  });

  describe('Demo', () => {
    it('zeigt die verbleibenden Fragen mit den Zahlen vom Server', () => {
      status = { data: { aktiv: true, demo: { verbleibend: 2, gesamt: 3 } } };

      zeichne();

      expect(screen.getByText('Demo: noch 2 von 3 Fragen')).toBeInTheDocument();
    });

    it('zeigt statt des Feldes den Demo-Hinweis, wenn nichts mehr bleibt', () => {
      // 7: weder die alte (3) noch die neue Vorgabe (10). So zeigt der Test,
      // dass die Zahl im Satz vom Server kommt und nicht im Frontend steht.
      status = { data: { aktiv: true, demo: { verbleibend: 0, gesamt: 7 } } };

      zeichne();

      expect(screen.queryByLabelText('Deine Frage')).not.toBeInTheDocument();
      expect(
        screen.getByText(/auf 7 Fragen begrenzt\. Alles andere kannst du/),
      ).toBeInTheDocument();
    });
  });

  describe('Fragen', () => {
    it('schickt die Frage ohne Leerzeichen am Rand', async () => {
      zeichne();

      await userEvent.type(
        screen.getByLabelText('Deine Frage'),
        '  Was ist offen?  ',
      );
      await userEvent.click(screen.getByRole('button', { name: 'Fragen' }));

      await waitFor(() =>
        expect(mutate).toHaveBeenCalledWith('Was ist offen?'),
      );
    });

    it('schickt eine zu kurze Frage gar nicht erst ab', async () => {
      zeichne();

      await userEvent.type(screen.getByLabelText('Deine Frage'), 'ab');
      await userEvent.click(screen.getByRole('button', { name: 'Fragen' }));

      expect(await screen.findByText('Die Frage ist zu kurz.')).toBeVisible();
      // Jede Frage kostet - eine, die der Server ohnehin ablehnt, soll gar
      // nicht erst losgehen.
      expect(mutate).not.toHaveBeenCalled();
    });

    it('sperrt den Knopf und sagt an, dass gearbeitet wird', () => {
      fragen = { ...ruhe(), isPending: true };

      zeichne();

      expect(screen.getByRole('button', { name: 'Fragen' })).toBeDisabled();
      expect(screen.getByRole('status')).toHaveTextContent(
        'Der Assistent arbeitet …',
      );
    });
  });

  describe('Antwort und Vorschlaege', () => {
    it('zeigt die Antwort als Text', () => {
      fragen = {
        ...ruhe(),
        isSuccess: true,
        data: { antwort: '<b>Zwei</b> Aufgaben sind offen.', vorschlaege: [] },
      };

      zeichne();

      // Als Text, nicht als HTML - die Antwort hat Aufgabentitel gelesen,
      // und die kann jeder Nutzer der Organisation schreiben.
      expect(
        screen.getByText('<b>Zwei</b> Aufgaben sind offen.'),
      ).toBeInTheDocument();
    });

    it('zeigt einen Vorschlag als Karte, die noch nicht angelegt ist', () => {
      fragen = {
        ...ruhe(),
        isSuccess: true,
        data: { antwort: 'Hier ein Vorschlag.', vorschlaege: [vorschlag] },
      };

      zeichne();

      const karte = screen.getByRole('article', {
        name: 'Vorschlag: Login bricht bei Umlauten ab',
      });
      expect(karte).toHaveTextContent('Vorschlag – noch nicht angelegt');
      expect(karte).toHaveTextContent('Umlaute funktionieren');
      expect(karte).toHaveTextContent('Zuständig: Max Muster');
    });

    it('reicht beim Uebernehmen die Vorlage fuer den Anlegen-Dialog nach oben', async () => {
      fragen = {
        ...ruhe(),
        isSuccess: true,
        data: { antwort: '…', vorschlaege: [vorschlag] },
      };
      zeichne();

      await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));

      // Nicht angelegt - nur die Vorlage fuer den Dialog. Gespeichert wird
      // erst dort, mit "Anlegen".
      expect(beimUebernehmen).toHaveBeenCalledWith(
        {
          projektId: 'p1',
          title: 'Login bricht bei Umlauten ab',
          description:
            'Passwörter mit Umlaut scheitern.\n\nAkzeptanzkriterien:\n- Umlaute funktionieren',
          faellig: '2026-12-18T09:00',
          assigneeId: 'nutzer-1',
        },
        // Derselbe Vorschlag, nicht nur ein gleicher: Die Seite erkennt ihn
        // nach dem Anlegen an seiner Identitaet wieder.
        vorschlag,
      );
    });

    it('zeigt einen angelegten Vorschlag mit Haken und ohne Knopf', () => {
      fragen = {
        ...ruhe(),
        isSuccess: true,
        data: { antwort: '…', vorschlaege: [vorschlag] },
      };

      zeichne(new Set([vorschlag]));

      const karte = screen.getByRole('article', {
        name: 'Vorschlag: Login bricht bei Umlauten ab',
      });
      expect(karte).toHaveTextContent('Vorschlag – angelegt');
      expect(karte).toHaveTextContent('Angelegt ✓');
      // Kein Knopf, auch kein gesperrter: Ein zweites Anlegen soll nicht
      // einmal angeboten werden (in Produktion so passiert, 10.12.2026).
      expect(
        screen.queryByRole('button', { name: 'Übernehmen' }),
      ).not.toBeInTheDocument();
    });

    it('markiert nur den angelegten Vorschlag, nicht seine Nachbarn', () => {
      const zweiter: Vorschlag = { ...vorschlag, title: 'Zweiter Vorschlag' };
      fragen = {
        ...ruhe(),
        isSuccess: true,
        data: { antwort: '…', vorschlaege: [vorschlag, zweiter] },
      };

      zeichne(new Set([vorschlag]));

      expect(
        screen.getByRole('article', { name: 'Vorschlag: Zweiter Vorschlag' }),
      ).toHaveTextContent('Vorschlag – noch nicht angelegt');
      expect(
        screen.getAllByRole('button', { name: 'Übernehmen' }),
      ).toHaveLength(1);
    });

    it('beginnt bei einer neuen Antwort von vorn, auch bei gleichem Inhalt', () => {
      // Dieselbe Frage zweimal gestellt: gleicher Inhalt, aber neue Objekte.
      // Der neue Vorschlag ist noch nicht angelegt - auch wenn er genauso
      // heisst. Mit einem Vergleich ueber den Inhalt oder den Index waere er
      // hier faelschlich schon markiert.
      const ausNeuerAntwort: Vorschlag = { ...vorschlag };
      fragen = {
        ...ruhe(),
        isSuccess: true,
        data: { antwort: '…', vorschlaege: [ausNeuerAntwort] },
      };

      zeichne(new Set([vorschlag]));

      expect(
        screen.getByRole('button', { name: 'Übernehmen' }),
      ).toBeInTheDocument();
    });
  });

  describe('Fehler', () => {
    it.each([
      [
        'eine Grenze mit Grund: die Meldung des Servers',
        new ApiFehler('Das ist ein Demoprojekt.', 429, undefined, 'DEMO_LIMIT'),
        'Das ist ein Demoprojekt.',
      ],
      [
        'die Anfragegrenze je IP: eigener Text',
        new ApiFehler('ThrottlerException: Too Many Requests', 429),
        'Zu viele Fragen in kurzer Zeit. Bitte warte eine Minute.',
      ],
      [
        'eine Zeitueberschreitung: die Meldung des Servers',
        new ApiFehler('Der Assistent hat zu lange gebraucht.', 504),
        'Der Assistent hat zu lange gebraucht.',
      ],
    ])('zeigt fuer %s', (_fall, fehler, meldung) => {
      fragen = { ...ruhe(), isError: true, error: fehler };

      zeichne();

      expect(screen.getByRole('alert')).toHaveTextContent(meldung);
    });
  });
});
