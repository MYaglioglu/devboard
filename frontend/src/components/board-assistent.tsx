'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { Hinweis, Knopf, Textbereich } from '@/components/ui';
import {
  fehlertext,
  useAssistentFragen,
  useAssistentStatus,
  vorlageAusVorschlag,
  type AufgabenVorlage,
  type Vorschlag,
} from '@/lib/assistent';

/** Dieselben Grenzen wie im Backend (`board-assistant.controller.ts`). */
const frageSchema = z.object({
  frage: z
    .string()
    .trim()
    .min(3, 'Die Frage ist zu kurz.')
    .max(1000, 'Die Frage darf höchstens 1000 Zeichen lang sein.'),
});

type FrageFormular = z.infer<typeof frageSchema>;

/** Wortlaut wie im Plan; die ZAHL kommt vom Server, der Satz von hier. */
const DEMO_ERSCHOEPFT =
  'Das ist ein Demoprojekt – der Assistent ist hier auf 3 Fragen begrenzt. Alles andere kannst du weiter ausprobieren.';

const formatiereTag = (tag: string) =>
  // Mittag statt Mitternacht: Ein Tag `JJJJ-MM-TT` als Mitternacht gelesen
  // koennte in einer Zone westlich von UTC auf den Vortag rutschen.
  new Date(`${tag}T12:00:00`).toLocaleDateString('de-DE', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  });

/**
 * "Frag dein Board…" - das Eingabefeld des Assistenten (Scheibe 4b).
 *
 * ============================================================================
 * WAS DIESE KOMPONENTE NICHT TUT
 * ============================================================================
 * Sie speichert keine Aufgabe. Ein Vorschlag wird zur Karte mit
 * "Übernehmen", und das oeffnet den bestehenden Anlegen-Dialog. Erst dessen
 * "Anlegen" ruft `POST .../tasks` auf. Die erste Regel aus ADR-022 steht
 * damit auch in der Oberflaeche: Zwischen Modell und Datenbank sitzt ein
 * Klick eines Menschen.
 *
 * Ausgeblendet ist sie, solange der Status nicht `aktiv: true` meldet - also
 * auch waehrend des Ladens und bei einem Fehler. Ein Feld, das erst
 * erscheint und dann verschwindet, waere unruhiger als eines, das spaet
 * kommt.
 */
export function BoardAssistent({
  orgId,
  projektId,
  beimUebernehmen,
}: {
  orgId: string;
  projektId: string;
  beimUebernehmen: (vorlage: AufgabenVorlage) => void;
}) {
  const status = useAssistentStatus(orgId, projektId);
  const fragen = useAssistentFragen(orgId, projektId);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FrageFormular>({
    resolver: zodResolver(frageSchema),
    defaultValues: { frage: '' },
  });

  if (!status.data?.aktiv) {
    return null;
  }

  const demo = status.data.demo;
  const erschoepft = demo !== null && demo.verbleibend === 0;

  // `mutate` statt `mutateAsync`: Fehler landen in `fragen.error` und werden
  // unten angezeigt - ein `await` haette hier nur ein try/catch gebraucht,
  // das denselben Zustand von Hand nachbaut.
  const absenden = handleSubmit(({ frage }) => fragen.mutate(frage));

  return (
    <section
      aria-labelledby="assistent-titel"
      className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="assistent-titel" className="text-sm font-medium">
          Frag dein Board
        </h2>
        {demo && !erschoepft && (
          <span className="text-xs text-zinc-500">
            Demo: noch {demo.verbleibend} von {demo.gesamt} Fragen
          </span>
        )}
      </div>

      {erschoepft ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {DEMO_ERSCHOEPFT}
        </p>
      ) : (
        <form onSubmit={absenden} className="flex flex-col gap-2" noValidate>
          <Textbereich
            label="Deine Frage"
            placeholder="Was ist diese Woche fällig? Oder: Leg an: Login bricht bei Umlauten ab, bis Freitag, Max"
            rows={2}
            fehler={errors.frage?.message}
            {...register('frage')}
          />
          <div className="flex items-center gap-3">
            <Knopf disabled={fragen.isPending}>Fragen</Knopf>
            {/* `role="status"`: Ein Screenreader sagt an, dass gearbeitet
                wird - ein gesperrter Knopf allein ist stumm. */}
            {fragen.isPending && (
              <span role="status" className="text-sm text-zinc-500">
                Der Assistent arbeitet …
              </span>
            )}
          </div>
        </form>
      )}

      {fragen.isError && <Hinweis>{fehlertext(fragen.error)}</Hinweis>}

      {fragen.isSuccess && (
        <div className="flex flex-col gap-3">
          {/* Als Text, nie als HTML: Die Antwort stammt von einem Modell, das
              Aufgabentitel gelesen hat - und die kann jeder schreiben. React
              maskiert sie hier von selbst. */}
          <p
            aria-live="polite"
            className="whitespace-pre-line text-sm text-zinc-800 dark:text-zinc-200"
          >
            {fragen.data.antwort}
          </p>
          {fragen.data.vorschlaege.map((vorschlag, index) => (
            <VorschlagsKarte
              // Vorschlaege haben keine ID - sie existieren ja noch nicht.
              // Der Index ist hier stabil: Die Liste aendert sich nur als
              // Ganzes, mit der naechsten Frage.
              key={index}
              vorschlag={vorschlag}
              beimUebernehmen={() =>
                beimUebernehmen(vorlageAusVorschlag(vorschlag, projektId))
              }
            />
          ))}
        </div>
      )}
    </section>
  );
}

function VorschlagsKarte({
  vorschlag,
  beimUebernehmen,
}: {
  vorschlag: Vorschlag;
  beimUebernehmen: () => void;
}) {
  return (
    <article
      aria-label={`Vorschlag: ${vorschlag.title}`}
      className="flex flex-col gap-2 rounded-lg border border-dashed border-emerald-400 p-3 dark:border-emerald-700"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
            Vorschlag – noch nicht angelegt
          </p>
          <h3 className="text-sm font-medium">{vorschlag.title}</h3>
        </div>
        <button
          type="button"
          onClick={beimUebernehmen}
          className="shrink-0 rounded-lg border border-emerald-600 px-3 py-1.5 text-sm text-emerald-700 transition hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950"
        >
          Übernehmen
        </button>
      </div>
      {vorschlag.description && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {vorschlag.description}
        </p>
      )}
      {vorschlag.akzeptanzkriterien.length > 0 && (
        <ul className="list-disc pl-5 text-sm text-zinc-600 dark:text-zinc-400">
          {vorschlag.akzeptanzkriterien.map((kriterium) => (
            <li key={kriterium}>{kriterium}</li>
          ))}
        </ul>
      )}
      <p className="text-xs text-zinc-500">
        Fällig: {vorschlag.dueDate ? formatiereTag(vorschlag.dueDate) : '–'} ·
        Zuständig: {vorschlag.zustaendig ?? 'offen'}
      </p>
    </article>
  );
}
