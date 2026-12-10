'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ApiFehler } from './api';
import type { AufgabenStatus } from './aufgaben';
import { useAuth } from './auth-context';
import { VORGABE_STUNDE } from './kalender-raster';
import { organisationKey } from './organisationen';

/**
 * Ein Aufgabenvorschlag des Assistenten - GESPEICHERT IST ER NICHT.
 *
 * Die Felder heissen wie im Koerper von `POST .../tasks` (Backend:
 * `assistant/vorschlag.ts`). Dazu zwei nur fuer die Anzeige:
 * `akzeptanzkriterien` und `zustaendig` (der Name zu `assigneeId`).
 */
export interface Vorschlag {
  title: string;
  description: string | null;
  akzeptanzkriterien: string[];
  status: AufgabenStatus;
  /** Ein Tag `JJJJ-MM-TT` ohne Uhrzeit. */
  dueDate: string | null;
  assigneeId: string | null;
  zustaendig: string | null;
}

export interface AssistentAntwort {
  antwort: string;
  vorschlaege: Vorschlag[];
}

export interface AssistentStatus {
  aktiv: boolean;
  demo: { verbleibend: number; gesamt: number } | null;
}

/**
 * Was der Anlegen-Dialog zum Vorbelegen braucht - in der Form SEINER Felder,
 * nicht in der Form der API. Die Uebersetzung steht in
 * `vorlageAusVorschlag`, als reine Funktion getestet.
 */
export interface AufgabenVorlage {
  projektId: string;
  title: string;
  description: string;
  /** Wert fuer `<input type="datetime-local">`, oder leer. */
  faellig: string;
  /** Nutzer-ID, oder leer fuer "niemand". */
  assigneeId: string;
}

const statusKey = (orgId: string, projektId: string) =>
  [
    ...organisationKey(orgId),
    'projects',
    projektId,
    'assistant',
    'status',
  ] as const;

/**
 * Ob der Assistent an ist, und wie viele Demo-Fragen bleiben.
 *
 * `retry: false`: Schlaegt die Abfrage fehl, bleibt das Feld einfach
 * ausgeblendet. Drei Wiederholungen wuerden das Ausblenden nur verzoegern.
 */
export function useAssistentStatus(orgId: string, projektId: string) {
  const { authFetch } = useAuth();

  return useQuery({
    queryKey: statusKey(orgId, projektId),
    queryFn: () =>
      authFetch<AssistentStatus>(
        `/organizations/${orgId}/projects/${projektId}/assistant/status`,
      ),
    retry: false,
  });
}

/**
 * Eine Frage stellen.
 *
 * Eine MUTATION, keine Abfrage, obwohl nur gelesen wird: Jede Frage kostet
 * Geld und zaehlt gegen das Kontingent. Eine Abfrage wuerde TanStack Query
 * beim Fensterwechsel oder Neuverbinden still wiederholen - jedes Mal eine
 * bezahlte Frage, die niemand gestellt hat.
 */
export function useAssistentFragen(orgId: string, projektId: string) {
  const { authFetch } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (frage: string) =>
      authFetch<AssistentAntwort>(
        `/organizations/${orgId}/projects/${projektId}/assistant`,
        { method: 'POST', body: JSON.stringify({ frage }) },
      ),
    // Nach JEDER Frage, auch einer gescheiterten: Gebucht wird auch bei 422
    // oder 504, und der Demo-Zaehler soll stimmen. Die Zahl kommt vom Server -
    // hier wird nicht mitgezaehlt.
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: statusKey(orgId, projektId),
      });
    },
  });
}

/**
 * Die Meldung fuer einen gescheiterten Aufruf.
 *
 * ============================================================================
 * ZWEI ARTEN VON 429
 * ============================================================================
 * Mit `grund` (DEMO_LIMIT, ORG_LIMIT, GLOBAL_LIMIT) kommt die Meldung vom
 * Server und ist fuer Menschen geschrieben. Ohne `grund` hat die allgemeine
 * Anfragegrenze je IP zugeschlagen; deren Meldung ist englischer
 * Bibliothekstext. An genau diesem Feld unterscheidet das Frontend die beiden
 * Faelle (09_API.md).
 */
export function fehlertext(fehler: unknown): string {
  if (!(fehler instanceof ApiFehler)) {
    return 'Der Assistent ist gerade nicht erreichbar. Bitte versuche es später noch einmal.';
  }
  if (fehler.status === 429 && !fehler.grund) {
    return 'Zu viele Fragen in kurzer Zeit. Bitte warte eine Minute.';
  }
  return fehler.message;
}

/**
 * Macht aus einem Vorschlag die Vorbelegung des Anlegen-Dialogs.
 *
 * - Die Akzeptanzkriterien haengen als Liste an der Beschreibung: Eine
 *   Aufgabe hat keine eigene Spalte dafuer, und wegwerfen waere schade.
 * - Der Tag bekommt die Uhrzeit, die auch ein Klick im Kalender vorgibt
 *   (`VORGABE_STUNDE`). `datetime-local` braucht eine Uhrzeit, und der
 *   Assistent liefert bewusst keine - die Zeitzone entscheidet erst K.6.
 *   Als Zeichenkette OHNE Zone: Das Feld zeigt genau das, was auf der Uhr
 *   des Nutzers stehen soll.
 */
export function vorlageAusVorschlag(
  vorschlag: Vorschlag,
  projektId: string,
): AufgabenVorlage {
  const teile = [vorschlag.description ?? ''];
  if (vorschlag.akzeptanzkriterien.length > 0) {
    teile.push(
      [
        'Akzeptanzkriterien:',
        ...vorschlag.akzeptanzkriterien.map((k) => `- ${k}`),
      ].join('\n'),
    );
  }

  return {
    projektId,
    title: vorschlag.title,
    description: teile.filter((t) => t !== '').join('\n\n'),
    faellig: vorschlag.dueDate
      ? `${vorschlag.dueDate}T${String(VORGABE_STUNDE).padStart(2, '0')}:00`
      : '',
    assigneeId: vorschlag.assigneeId ?? '',
  };
}
