import type { TaskStatus } from '../generated/prisma/enums';

/** Mehr Vorschlaege zeigt der Assistent je Frage nicht an (Plan, Scheibe 4). */
export const MAX_VORSCHLAEGE = 3;

/**
 * Ein Aufgabenvorschlag, wie ihn der NUTZER bekommt - nicht das Modell.
 *
 * ============================================================================
 * WARUM DIE FELDER WIE BEI POST .../tasks HEISSEN
 * ============================================================================
 * Gespeichert wird ein Vorschlag nur ueber den bestehenden Endpoint, mit
 * allen Pruefungen, die es dort schon gibt (ADR-022, erste Regel). Tragen die
 * Felder dieselben Namen und Formate, fuellt das Frontend den Anlegen-Dialog
 * ohne Uebersetzungstabelle. Dazu kommen zwei Felder nur fuer die Anzeige:
 * `akzeptanzkriterien` (eine Aufgabe hat dafuer keine Spalte) und
 * `zustaendig`, der Name zur `assigneeId`.
 */
export interface Vorschlag {
  title: string;
  description: string | null;
  akzeptanzkriterien: string[];
  status: TaskStatus;
  /** Ein Tag im Format JJJJ-MM-TT, ohne Uhrzeit - die Zeitzone entscheidet erst K.6. */
  dueDate: string | null;
  /** Die NUTZER-ID, wie `POST .../tasks` sie erwartet. Das Modell sieht sie nie. */
  assigneeId: string | null;
  zustaendig: string | null;
}
