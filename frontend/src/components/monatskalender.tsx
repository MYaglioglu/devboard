'use client';

import {
  DndContext,
  DragOverlay,
  KeyboardCode,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import Link from 'next/link';
import { useState } from 'react';

import {
  amSelbenTag,
  langesDatum,
  monatsName,
  monatsraster,
  wochentagsNamen,
} from '@/lib/kalender-raster';
import { nachTagenGruppiert, tagesSchluessel } from '@/lib/kalender';
import type { Kalendereintrag } from '@/lib/kalender';
import type { Monatszeiger } from '@/lib/kalender-raster';
import type {
  Announcements,
  CollisionDetection,
  DragEndEvent,
  DragStartEvent,
  KeyboardCoordinateGetter,
} from '@dnd-kit/core';

/**
 * ============================================================================
 * DER MONATSKALENDER
 * ============================================================================
 * Diese Komponente RECHNET NICHT. Sie ruft `monatsraster` auf und stellt dar,
 * was zurueckkommt. Jede Datumsarithmetik steht in `kalender-raster.ts` und
 * ist dort ohne React geprueft.
 *
 * Das ist dieselbe Aufteilung wie beim Board (`board-logik.ts` gegen
 * `board.tsx`), und der Grund ist derselbe: Ein Fehler in der Rasterrechnung
 * soll von einem Test gefunden werden, der drei Zeilen lang ist - nicht von
 * einem, der einen Browser hochfaehrt.
 *
 * ============================================================================
 * WARUM `<table>` UND NICHT EIN GRID AUS DIVS
 * ============================================================================
 * Ein `grid-cols-7` mit 42 Divs saehe identisch aus und waere weniger Markup.
 * Ein Kalender IST aber eine Tabelle: Die Spalte sagt den Wochentag, die Zeile
 * die Woche. Genau diese Beziehung geht in Divs verloren.
 *
 * Fuer einen Screenreader ist der Unterschied gross: In einer Tabelle wird
 * beim Betreten einer Zelle die zugehoerige Spaltenueberschrift mitgelesen -
 * "Mittwoch, 16". Bei Divs hoert man "16" und muss selbst zaehlen.
 *
 * Deshalb steht hier auch `<th scope="col">` und nicht nur `<th>`: Ohne
 * `scope` muss der Screenreader raten, ob die Ueberschrift fuer die Spalte
 * oder die Zeile gilt.
 */
export function Monatskalender({
  monat,
  eintraege,
  heute,
  orgId,
  beiTagKlick,
  beimVerschieben,
}: {
  monat: Monatszeiger;
  eintraege: Kalendereintrag[];
  /**
   * Der heutige Tag - hineingereicht, nicht hier ermittelt.
   *
   * `new Date()` in der Komponente waere bequemer und wuerde den Test von der
   * Uhr abhaengig machen: "hebt heute hervor" waere nur an dem Tag pruefbar,
   * an dem man ihn schreibt. Die Lehre steht seit Sprint 3 dreimal im Projekt.
   */
  heute: Date;
  orgId: string;
  /**
   * Wird gerufen, wenn jemand die freie Flaeche eines Tages anklickt.
   *
   * Die Komponente entscheidet NICHT, was dann passiert - sie meldet nur den
   * Tag. Ob daraus ein Dialog wird, eine Navigation oder gar nichts, gehoert
   * der Seite. Dadurch bleibt der Komponententest ohne Zwischenspeicher und
   * ohne Attrappe: Er reicht eine Funktion hinein und sieht nach, ob sie mit
   * dem richtigen Datum gerufen wurde.
   */
  beiTagKlick: (tag: Date) => void;
  /**
   * Wird gerufen, wenn ein Termin auf einem ANDEREN Tag abgelegt wird.
   *
   * Wie `beiTagKlick`: Die Komponente meldet nur, was der Nutzer getan hat.
   * Die neue Uhrzeit ausrechnen, speichern, zuruecknehmen - das macht die
   * Seite. So bleibt dieser Test ohne Zwischenspeicher und ohne Netz.
   */
  beimVerschieben: (termin: Kalendereintrag, zielTag: Date) => void;
}) {
  const raster = monatsraster(monat);

  /**
   * Der gerade gezogene Termin - nur fuer die schwebende Kopie (DragOverlay).
   *
   * ==========================================================================
   * WARUM EINE SCHWEBENDE KOPIE UND NICHT DIE KACHEL SELBST
   * ==========================================================================
   * Beim Board wandert die Karte selbst (`transform`), weil sie in ihrer
   * Spalte bleibt und die Nachbarn ausweichen. Im Kalender verlaesst der
   * Termin seine Zelle. Die Kachel sitzt aber in einer Tabellenzelle, und
   * Zellen, die spaeter im Markup kommen, werden UEBER ihr gemalt - der
   * Termin verschwaende beim Ziehen unter dem Nachbartag.
   *
   * `DragOverlay` malt eine Kopie ueber allem. Die Kachel bleibt blass an
   * ihrem Platz und zeigt, wo der Termin herkommt.
   */
  const [gezogen, setzeGezogen] = useState<Kalendereintrag | null>(null);

  /**
   * Maus und Tastatur, wie beim Board - aber mit zwei Unterschieden.
   *
   * 1. Nur die LEERTASTE nimmt auf. Die Kachel ist ein Link, und Enter auf
   *    einem Link heisst "oeffnen". Nimmt Enter stattdessen auf, ist der Link
   *    fuer Tastaturnutzer kaputt. Ablegen geht weiter mit beiden.
   * 2. Die Pfeiltasten springen um eine ZELLE, nicht um 25 Pixel (die Vorgabe
   *    von dnd-kit). Ein Kalender hat Tage, keine Pixel - wer "rechts" drueckt,
   *    meint "morgen".
   */
  const sensoren = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      keyboardCodes: {
        start: [KeyboardCode.Space],
        cancel: [KeyboardCode.Esc],
        end: [KeyboardCode.Space, KeyboardCode.Enter],
      },
      coordinateGetter: umEineZelle,
    }),
  );

  const beimAblegen = ({ active, over }: DragEndEvent) => {
    setzeGezogen(null);

    const termin = terminAus(active.data.current);
    const zielTag = tagAus(over?.data.current);

    // Ausserhalb losgelassen oder auf denselben Tag: nichts tun. Kein PATCH,
    // der nichts aendert - und keine Fehlermeldung, denn der Nutzer hat es sich
    // nur anders ueberlegt.
    if (!termin || !zielTag || amSelbenTag(new Date(termin.dueDate), zielTag)) {
      return;
    }

    beimVerschieben(termin, zielTag);
  };

  // Einmal gruppieren statt 42 mal filtern - siehe Begruendung in
  // `nachTagenGruppiert`.
  const nachTag = nachTagenGruppiert(eintraege);

  return (
    <DndContext
      sensors={sensoren}
      collisionDetection={zielTagFinden}
      accessibility={{
        announcements: ANSAGEN,
        screenReaderInstructions: ANLEITUNG,
      }}
      onDragStart={({ active }: DragStartEvent) =>
        setzeGezogen(terminAus(active.data.current) ?? null)
      }
      onDragCancel={() => setzeGezogen(null)}
      onDragEnd={beimAblegen}
    >
      <table className="w-full table-fixed border-collapse">
        <caption className="sr-only">
          Termine im {monatsName(monat)}, nach Kalendertagen
        </caption>

        <thead>
          <tr>
            {wochentagsNamen().map((name) => (
              <th
                key={name}
                scope="col"
                className="pb-2 text-center text-[11px] font-medium uppercase tracking-wide text-still"
              >
                {name}
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {/* In Wochen zerlegt, weil eine Tabellenzeile sieben Zellen hat. Das
            Raster selbst ist bewusst flach: Waere es verschachtelt, muesste
            die reine Funktion eine Entscheidung ueber die Darstellung
            treffen. */}
          {Array.from({ length: raster.length / 7 }, (_, woche) => (
            <tr key={woche}>
              {raster.slice(woche * 7, woche * 7 + 7).map((tag) => (
                <Tageszelle
                  key={tag.datum.getTime()}
                  datum={tag.datum}
                  imMonat={tag.imMonat}
                  istHeute={amSelbenTag(tag.datum, heute)}
                  termine={nachTag.get(tagesSchluessel(tag.datum)) ?? []}
                  orgId={orgId}
                  beiTagKlick={beiTagKlick}
                />
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <DragOverlay>
        {gezogen && (
          <div
            className={`w-40 truncate rounded border-l-2 bg-flaeche px-1 py-0.5 text-[11px] shadow-lg ${
              statusFarbe[gezogen.status] ?? 'border-l-rand-stark'
            }`}
          >
            <span className="text-still">{uhrzeit(gezogen.dueDate)}</span>{' '}
            {gezogen.title}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

/**
 * ============================================================================
 * WELCHER TAG IST GEMEINT?
 * ============================================================================
 * Mit der Maus: der Tag UNTER DEM ZEIGER (`pointerWithin`). Das Board nimmt
 * `closestCorners`, weil Spalten unterschiedlich lang sind. Im Kalender sind
 * alle Zellen gleich gross, und gemeint ist, worauf man zeigt - nicht, welche
 * Zelle der Kachel am naechsten ist. Ausserhalb der Tabelle trifft
 * `pointerWithin` nichts, und das Ablegen dort bricht ab, wie es soll.
 *
 * Mit der Tastatur gibt es keinen Zeiger (`pointerCoordinates` ist `null`).
 * Dann zaehlt die Zelle, deren Mitte der Kachel am naechsten ist - und weil
 * `umEineZelle` immer genau eine Zellenbreite springt, ist das der Nachbartag.
 */
const zielTagFinden: CollisionDetection = (argumente) =>
  argumente.pointerCoordinates
    ? pointerWithin(argumente)
    : closestCenter(argumente);

/**
 * Die Pfeiltasten bewegen um eine Zelle. Breite und Hoehe kommen aus einer
 * gemessenen Zelle - alle sind gleich gross (`table-fixed`, `h-28`).
 *
 * `undefined` fuer jede andere Taste heisst: keine Bewegung. So verhaelt sich
 * auch die Vorgabe von dnd-kit.
 */
const umEineZelle: KeyboardCoordinateGetter = (
  ereignis,
  { currentCoordinates, context },
) => {
  const zelle = context.droppableRects.values().next().value;
  if (!zelle) return undefined;

  const { x, y } = currentCoordinates;

  switch (ereignis.code) {
    case KeyboardCode.Right:
      return { x: x + zelle.width, y };
    case KeyboardCode.Left:
      return { x: x - zelle.width, y };
    case KeyboardCode.Down:
      return { x, y: y + zelle.height };
    case KeyboardCode.Up:
      return { x, y: y - zelle.height };
    default:
      return undefined;
  }
};

/**
 * Was an einem Ziehvorgang haengt, ist fuer TypeScript `Record<string, any>`.
 * Statt es blind zu `Kalendereintrag` zu erklaeren, wird nachgesehen - so
 * bleibt das Projekt ohne `any`, auch an der Naht zur Bibliothek.
 */
function terminAus(daten: unknown): Kalendereintrag | undefined {
  if (typeof daten !== 'object' || daten === null || !('termin' in daten)) {
    return undefined;
  }
  return daten.termin as Kalendereintrag;
}

function tagAus(daten: unknown): Date | undefined {
  if (typeof daten !== 'object' || daten === null || !('tag' in daten)) {
    return undefined;
  }
  return daten.tag instanceof Date ? daten.tag : undefined;
}

/**
 * ============================================================================
 * WAS EIN SCREENREADER BEIM ZIEHEN HOERT
 * ============================================================================
 * dnd-kit sagt von sich aus an, was passiert - auf Englisch und mit den
 * internen Kennungen: "Draggable item aufgabe-1 was moved over droppable area
 * tag:2026-11-17". Das ist fuer niemanden verstaendlich.
 *
 * Hier stehen Titel und ausgeschriebener Tag. Die Ansagen sind der einzige
 * Weg, auf dem ein blinder Nutzer erfaehrt, wo der Termin gerade schwebt.
 */
const ANLEITUNG = {
  draggable:
    'Leertaste nimmt den Termin auf. Pfeiltasten wählen den Tag, Leertaste legt ab, Escape bricht ab.',
};

const titelVon = (daten: unknown) => terminAus(daten)?.title ?? 'Termin';

const ANSAGEN: Announcements = {
  onDragStart: ({ active }) => `${titelVon(active.data.current)} aufgenommen.`,
  onDragOver: ({ over }) => {
    const tag = tagAus(over?.data.current);
    return tag ? `Über ${langesDatum(tag)}.` : 'Über keinem Tag.';
  },
  onDragEnd: ({ active, over }) => {
    const tag = tagAus(over?.data.current);
    return tag
      ? `${titelVon(active.data.current)} auf ${langesDatum(tag)} gelegt.`
      : `${titelVon(active.data.current)} bleibt, wo er war.`;
  },
  onDragCancel: ({ active }) =>
    `Abgebrochen. ${titelVon(active.data.current)} bleibt, wo er war.`,
};

/**
 * Die Farbe eines Termins nach seinem Status.
 *
 * Bewusst kein `never`-Vollstaendigkeitstest wie beim Erzeugen: Kommt im
 * Backend ein vierter Status dazu, soll die alte Fassung im Browser ihn
 * ertragen und grau darstellen - nicht abstuerzen. Die Regel aus Sprint 4:
 * beim Erzeugen auf Vollstaendigkeit pruefen, beim Empfangen nicht.
 */
const statusFarbe: Record<string, string> = {
  TODO: 'border-l-still',
  IN_PROGRESS: 'border-l-akzent',
  DONE: 'border-l-rand-stark',
};

function Tageszelle({
  datum,
  imMonat,
  istHeute,
  termine,
  orgId,
  beiTagKlick,
}: {
  datum: Date;
  imMonat: boolean;
  istHeute: boolean;
  termine: Kalendereintrag[];
  orgId: string;
  beiTagKlick: (tag: Date) => void;
}) {
  // Jeder Tag ist eine Ablageflaeche. Der Tag selbst haengt als `data` daran,
  // damit `beimAblegen` ihn nicht aus der Kennung zurueckparsen muss.
  const { setNodeRef, isOver } = useDroppable({
    id: `tag:${tagesSchluessel(datum)}`,
    data: { tag: datum },
  });

  return (
    <td
      ref={setNodeRef}
      className={`h-28 border border-rand p-1 align-top ${
        isOver ? 'bg-akzent/10 outline-2 -outline-offset-2 outline-akzent' : ''
      } ${
        // Vor- und Nachlauftage sind da, aber zurueckgenommen. Sie ganz
        // wegzulassen waere die Alternative - dann haette die erste Woche
        // Loecher, und der Blick verliert die Spalte.
        imMonat ? '' : 'bg-flaeche-gedaempft text-still'
      }`}
    >
      {/*
        Die Flex-Spalte steht in einem <div>, NICHT am <td>. Ein
        `display: flex` auf einer Tabellenzelle hebt ihr `table-cell`-Verhalten
        auf - die Zelle verliert damit ihre Ausrichtung im Raster, und die
        Spalten stehen nicht mehr untereinander. Ein Fehler, den man erst im
        Browser sieht und in keinem Test.

        `h-full` gibt der Spalte die Hoehe der Zelle, damit `flex-1` am Knopf
        weiter unten etwas zu verteilen hat.
      */}
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between">
          <span
            className={`grid h-5 w-5 place-items-center rounded-full text-[11px] ${
              istHeute ? 'bg-akzent font-medium text-akzent-text' : ''
            }`}
          >
            {datum.getDate()}
          </span>

          {/*
          Die Zahl erscheint erst, wenn mehr Termine da sind als Platz. Sie
          steht als `title` UND sichtbar - ein Zaehler, den man nur mit der
          Maus erfaehrt, ist fuer Tastaturnutzer nicht vorhanden.
        */}
          {termine.length > 2 && (
            <span className="text-[10px] text-still">
              +{termine.length - 2}
            </span>
          )}
        </div>

        <ul className="mt-0.5 flex flex-col gap-0.5">
          {termine.slice(0, 2).map((termin) => (
            <Terminkachel key={termin.id} termin={termin} orgId={orgId} />
          ))}
        </ul>

        {/*
        ==================================================================
        DIE ANLEGE-FLAECHE - EIN ECHTER KNOPF, KEIN onClick AUF DER ZELLE
        ==================================================================
        Naheliegend waere `onClick` am `<td>`. Das funktioniert mit der Maus
        und mit nichts sonst: Eine Tabellenzelle ist nicht fokussierbar, also
        gibt es sie fuer Tastatur und Screenreader nicht. Man muesste
        `tabIndex`, `role="button"` und die Behandlung von Enter und Leertaste
        von Hand nachruesten - also einen Knopf nachbauen.
        
        Ein `<button>` bringt all das mit. Der Preis ist ein Element mehr im
        Markup, und der ist gering.

        `flex-1` laesst ihn den Rest der Zelle fuellen - bei einem leeren Tag
        also fast die ganze Flaeche, bei einem vollen nur den Rand darunter.
        Der Klick trifft damit da, wo man ihn erwartet, ohne die Termine zu
        ueberdecken.

        Der zugaengliche Name nennt den TAG. "Aufgabe anlegen" allein waere im
        Screenreader 42 mal derselbe Knopf, und niemand wuesste, welcher.
      */}
        <button
          type="button"
          onClick={() => beiTagKlick(datum)}
          aria-label={`Aufgabe am ${langesDatum(datum)} anlegen`}
          className="mt-0.5 w-full flex-1 rounded text-left text-[11px] text-still opacity-0
          transition hover:bg-flaeche-gedaempft hover:opacity-100 focus-visible:opacity-100
          focus-visible:outline-2 focus-visible:outline-akzent"
        >
          {/* `aria-hidden`, weil der Name schon am Knopf steht - sonst laese ein
            Screenreader "plus Aufgabe am Dienstag ... anlegen". */}
          <span aria-hidden className="px-1">
            +
          </span>
        </button>
      </div>
    </td>
  );
}

/**
 * Ein Termin im Raster - zum Anklicken UND zum Ziehen.
 *
 * Gezogen wird am ganzen `<li>`, nicht an einem eigenen Griff wie beim Board.
 * Die Kachel ist 11 Pixel hoch; ein Griff darin waere kaum zu treffen. Dass
 * ein Klick trotzdem den Link oeffnet, sichert die 5-Pixel-Schwelle des
 * Zeiger-Sensors: Erst eine echte Bewegung ist ein Ziehen.
 */
function Terminkachel({
  termin,
  orgId,
}: {
  termin: Kalendereintrag;
  orgId: string;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: termin.id,
    data: { termin },
  });

  return (
    <li
      ref={setNodeRef}
      {...listeners}
      className={`cursor-grab ${isDragging ? 'opacity-40' : ''}`}
    >
      <Link
        // Die Beschreibung aus `attributes` sagt dem Screenreader, dass die
        // Leertaste den Termin aufnimmt. Die Rolle bleibt `link` - die
        // uebrigen `attributes` (role="button", tabIndex) wuerden aus dem
        // Link einen Knopf machen und einen zweiten Tabstopp anlegen.
        aria-describedby={attributes['aria-describedby']}
        // Ohne das startet der Browser beim Ziehen sein EIGENES Drag &
        // Drop fuer Links (URL ziehen) - und bricht unseres ab.
        draggable={false}
        href={`/organizations/${orgId}/projects/${termin.project.id}`}
        // `title` traegt den vollen Text, weil die Kachel ihn abschneidet.
        title={`${uhrzeit(termin.dueDate)} · ${termin.title} · ${termin.project.name}`}
        className={`block truncate rounded border-l-2 bg-flaeche-gedaempft px-1 py-0.5
                text-[11px] transition hover:bg-rand ${
                  statusFarbe[termin.status] ?? 'border-l-rand-stark'
                } ${termin.status === 'DONE' ? 'text-still line-through' : ''}`}
      >
        <span className="text-still">{uhrzeit(termin.dueDate)}</span>{' '}
        {termin.title}
      </Link>
    </li>
  );
}

/**
 * Die Uhrzeit eines Termins in der Zone des Betrachters.
 *
 * `toLocaleTimeString` ohne feste Zone nimmt die des Browsers - genau das ist
 * gewollt. Der Server liefert `2026-09-15T13:30:00.000Z`; wer in Berlin sitzt,
 * soll 15:30 sehen.
 *
 * Dass die Umrechnung hier passiert und nicht auf dem Server, ist die
 * Entscheidung aus 09_API.md: Der Server kennt die Zone des Betrachters nicht
 * und muesste sie raten.
 */
const uhrzeit = (iso: string): string =>
  new Date(iso).toLocaleTimeString('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
  });
