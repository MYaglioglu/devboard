import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { kalenderKey, useTerminVerschieben } from './kalender';
import type { Kalendereintrag } from './kalender';

/**
 * ============================================================================
 * DER HOOK WIRD MIT EINEM ECHTEN ZWISCHENSPEICHER GEPRUEFT
 * ============================================================================
 * Gefaelscht ist nur `authFetch` - also das Netz. Der `QueryClient` ist echt,
 * denn genau dessen Zustand ist die Aussage: Steht die Vorschau drin, solange
 * der Server noch rechnet? Steht nach einem Fehler wieder der alte Tag drin?
 * Eine Attrappe des Zwischenspeichers wuerde nur pruefen, ob wir sie so
 * aufrufen, wie wir es uns gedacht haben.
 *
 * Die Antwort des Servers ist ein Versprechen, das der Test SELBST einloest
 * oder verwirft. So laesst sich der Moment dazwischen ansehen - der Moment,
 * um den es bei "optimistisch" geht. Ein sofort aufgeloestes Versprechen
 * wuerde ihn ueberspringen.
 */
const authFetch = vi.fn();

vi.mock('./auth-context', () => ({
  useAuth: () => ({ authFetch }),
}));

const ORG = 'org-1';

const eintrag = (
  id: string,
  dueDate: string,
  projekt = 'projekt-1',
): Kalendereintrag => ({
  id,
  title: `Termin ${id}`,
  status: 'TODO',
  version: 3,
  dueDate,
  assignee: null,
  project: { id: projekt, name: 'Website-Relaunch' },
});

// Zwei Monate, die sich ueberlappen: Der 30.11. steht im November-Raster und
// als Vorlauftag im Dezember-Raster. Genau dieser Fall soll in beiden stimmen.
const november = kalenderKey(ORG, '2026-10-26', '2026-12-07');
const dezember = kalenderKey(ORG, '2026-11-30', '2027-01-11');

const ALT = '2026-11-30T13:00:00.000Z';
const NEU = '2026-12-02T13:00:00.000Z';

/** Ein Versprechen, das der Test von aussen einloest oder verwirft. */
function offeneAntwort() {
  let einloesen: (wert: unknown) => void = () => {};
  let verwerfen: (grund: unknown) => void = () => {};
  const versprechen = new Promise((ja, nein) => {
    einloesen = ja;
    verwerfen = nein;
  });
  return { versprechen, einloesen, verwerfen };
}

function aufbauen() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  queryClient.setQueryData(november, [
    eintrag('a', ALT),
    eintrag('b', '2026-11-12T08:00:00.000Z'),
  ]);
  queryClient.setQueryData(dezember, [eintrag('a', ALT)]);

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  const { result } = renderHook(() => useTerminVerschieben(ORG), { wrapper });

  const tagVon = (schluessel: readonly unknown[], id: string) =>
    queryClient
      .getQueryData<Kalendereintrag[]>(schluessel)
      ?.find((e) => e.id === id)?.dueDate;

  return { queryClient, result, tagVon };
}

describe('useTerminVerschieben', () => {
  beforeEach(() => {
    authFetch.mockReset();
  });

  it('schickt nur dueDate, ohne version, an die Aufgabe im richtigen Projekt', async () => {
    authFetch.mockResolvedValue({ id: 'a' });
    const { result } = aufbauen();

    await act(() =>
      result.current.mutateAsync({ termin: eintrag('a', ALT), dueDate: NEU }),
    );

    expect(authFetch).toHaveBeenCalledWith(
      '/organizations/org-1/projects/projekt-1/tasks/a',
      { method: 'PATCH', body: JSON.stringify({ dueDate: NEU }) },
    );
  });

  it('zeigt den neuen Tag sofort - in jedem Monat, der den Termin enthaelt', async () => {
    const antwort = offeneAntwort();
    authFetch.mockReturnValue(antwort.versprechen);
    const { result, tagVon } = aufbauen();

    act(() => {
      result.current.mutate({ termin: eintrag('a', ALT), dueDate: NEU });
    });

    // Der Server hat noch NICHT geantwortet - und trotzdem steht der neue Tag
    // schon im Zwischenspeicher. Das ist die ganze Aussage von "optimistisch".
    await waitFor(() => expect(tagVon(november, 'a')).toBe(NEU));
    expect(tagVon(dezember, 'a')).toBe(NEU);

    // Ein anderer Termin bleibt, wo er war.
    expect(tagVon(november, 'b')).toBe('2026-11-12T08:00:00.000Z');

    await act(async () => {
      antwort.einloesen({ id: 'a' });
      await antwort.versprechen;
    });
  });

  it('legt den Termin bei einem Fehler in JEDEM Monat zurueck', async () => {
    const antwort = offeneAntwort();
    authFetch.mockReturnValue(antwort.versprechen);
    const { result, tagVon } = aufbauen();

    act(() => {
      result.current.mutate({ termin: eintrag('a', ALT), dueDate: NEU });
    });
    await waitFor(() => expect(tagVon(november, 'a')).toBe(NEU));

    act(() => {
      antwort.verwerfen(new Error('Netz weg'));
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(tagVon(november, 'a')).toBe(ALT);
    expect(tagVon(dezember, 'a')).toBe(ALT);
  });

  it('entwertet danach Kalender und Board des Projekts', async () => {
    authFetch.mockResolvedValue({ id: 'a' });
    const { queryClient, result } = aufbauen();
    const entwerten = vi.spyOn(queryClient, 'invalidateQueries');

    await act(() =>
      result.current.mutateAsync({ termin: eintrag('a', ALT), dueDate: NEU }),
    );

    const schluessel = entwerten.mock.calls.map(([filter]) => filter?.queryKey);
    expect(schluessel).toContainEqual(['organizations', ORG, 'calendar']);
    expect(schluessel).toContainEqual(
      expect.arrayContaining(['projekt-1', 'tasks']),
    );
  });
});
