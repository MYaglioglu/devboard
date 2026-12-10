import { z } from 'zod';

import { TaskStatus } from '../../generated/prisma/enums';
import type { PrismaService } from '../../prisma/prisma.service';
import type { Vorschlag } from '../vorschlag';
import { definiereWerkzeug, type Werkzeug } from '../werkzeug';

/** Mehr Namen nennt ein Hinweis bei mehrdeutigem Treffer nicht. */
const MAX_GENANNTE_NAMEN = 5;

/**
 * Die Parameter von `aufgabeVorschlagen`.
 *
 * Grenzen wie in `createTaskSchema` (Titel 2 bis 200, Beschreibung bis 5000):
 * Was hier durchgeht, muss sich spaeter auch anlegen lassen - sonst bekaeme
 * der Nutzer einen Vorschlag, den "Anlegen" mit 400 ablehnt.
 *
 * Wie bei `aufgabenSuchen`: `strictObject`, kein Feld fuer Organisation,
 * Projekt oder IDs. Die Person kommt als NAME, nicht als ID - die ID
 * bestimmt der Server, und nur bei eindeutigem Treffer.
 */
export const aufgabeVorschlagenSchema = z.strictObject({
  titel: z
    .string()
    .trim()
    .min(2)
    .max(200)
    .describe('Kurzer Titel der Aufgabe.'),
  beschreibung: z
    .string()
    .trim()
    .max(5000)
    .optional()
    .describe(
      'Beschreibung in ein bis drei Sätzen. Weglassen, wenn nichts zu sagen ist.',
    ),
  akzeptanzkriterien: z
    .array(z.string().trim().min(1).max(300))
    .max(10)
    .optional()
    .describe('Prüfbare Kriterien, wann die Aufgabe erledigt ist.'),
  status: z
    .enum(TaskStatus)
    .optional()
    .describe('Spalte; weglassen für TODO (offen).'),
  faelligAm: z.iso
    .date({ error: 'Datum im Format JJJJ-MM-TT erwartet' })
    .optional()
    .describe(
      'Fälligkeit (JJJJ-MM-TT). Nur angeben, wenn der Nutzer einen Termin nennt.',
    ),
  zustaendig: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe('Name der zuständigen Person, wie der Nutzer ihn nennt.'),
});

/**
 * Das Vorschlags-Werkzeug (Scheibe 4) - eine SCHREIBENDE Absicht, die nichts
 * schreibt.
 *
 * ============================================================================
 * DIE ERSTE REGEL AUS ADR-022: SCHREIBEN NUR MIT BESTAETIGUNG
 * ============================================================================
 * In dieser Datei steht kein `create`, kein `update`, kein `delete`. Das
 * Werkzeug liest nur die Mitglieder, um einen Namen aufzuloesen, und gibt
 * einen Vorschlag zurueck. Gespeichert wird erst, wenn der Mensch im Dialog
 * "Anlegen" klickt - ueber den bestehenden `POST .../tasks`.
 *
 * Das ist auch die Antwort auf indirekte Prompt-Injection: Bringt ein
 * praeparierter Aufgabentitel das Modell dazu, dieses Werkzeug aufzurufen,
 * entsteht eine Karte, die ein Mensch sieht - keine Aufgabe.
 *
 * Ans Modell geht nur, DASS der Vorschlag angezeigt wurde, und was dabei
 * angepasst wurde. Die Nutzer-ID der zustaendigen Person sieht es nie.
 */
export function aufgabeVorschlagen(prisma: PrismaService): Werkzeug {
  return definiereWerkzeug({
    name: 'aufgabeVorschlagen',
    beschreibung:
      'Schlägt dem Nutzer eine neue Aufgabe im aktuellen Projekt vor. Speichert NICHT: ' +
      'Der Nutzer sieht eine Karte und legt die Aufgabe selbst an. Höchstens drei Vorschläge je Frage. ' +
      'Ein zweiter Aufruf mit demselben Titel ersetzt den ersten – so lässt sich ein Vorschlag berichtigen.',
    schema: aufgabeVorschlagenSchema,
    async ausfuehren(eingabe, kontext) {
      const hinweise: string[] = [];
      // Kennungen fuers Log (siehe `WerkzeugAusgabe.diagnose`). Die
      // Faelligkeit bekommt IMMER eine - genau diese Frage war offen, als in
      // Produktion "bis 20.12." ohne Datum auf der Karte ankam (10.12.2026):
      // Hat das Modell keins geschickt, oder wurde es verworfen?
      const diagnose: string[] = [];

      // ======================================================================
      // FAELLIGKEIT: GUELTIG UND NICHT IN DER VERGANGENHEIT
      // ======================================================================
      // Gueltig ist sie schon (Zod). Verglichen wird mit "heute" vom SERVER;
      // JJJJ-MM-TT laesst sich als Text vergleichen. Statt abzulehnen, faellt
      // nur das Datum weg - der Rest des Vorschlags ist ja brauchbar.
      let dueDate: string | null = null;
      if (!eingabe.faelligAm) {
        diagnose.push('datum_fehlt');
      } else if (eingabe.faelligAm < kontext.heute) {
        diagnose.push('datum_vergangen');
        hinweise.push(
          `Die Fälligkeit ${eingabe.faelligAm} liegt in der Vergangenheit und wurde weggelassen.`,
        );
      } else {
        diagnose.push('datum_ok');
        dueDate = eingabe.faelligAm;
      }

      // ======================================================================
      // ZUSTAENDIG: NAME -> NUTZER-ID, NUR BEI GENAU EINEM TREFFER
      // ======================================================================
      // Gesucht wird unter den Mitgliedern DIESER Organisation - der
      // Mandantenfilter steht in der WHERE-Bedingung wie in jedem Werkzeug.
      // Mitglieder ohne Namen findet `contains` nicht; ihre E-Mail als Ersatz
      // waere gegen ADR-022, Punkt 8.
      //
      // Bei mehreren Treffern wird NICHT geraten: "Max" kann Max Muster oder
      // Maximilian sein. Eine falsche Zuweisung, die der Nutzer uebersieht,
      // ist schlimmer als eine offene, die er bemerkt.
      let assigneeId: string | null = null;
      let zustaendig: string | null = null;
      if (eingabe.zustaendig) {
        const treffer = await prisma.membership.findMany({
          where: {
            organizationId: kontext.organizationId,
            user: {
              name: { contains: eingabe.zustaendig, mode: 'insensitive' },
            },
          },
          select: { user: { select: { id: true, name: true } } },
          orderBy: { user: { name: 'asc' } },
          // Einer mehr als genannt wird - so ist bekannt, ob es weitere gibt.
          take: MAX_GENANNTE_NAMEN + 1,
        });

        if (treffer.length === 1) {
          diagnose.push('zustaendig_ok');
          assigneeId = treffer[0].user.id;
          zustaendig = treffer[0].user.name;
        } else if (treffer.length === 0) {
          diagnose.push('zustaendig_unbekannt');
          hinweise.push(
            `Kein Mitglied heißt „${eingabe.zustaendig}“; die Zuständigkeit bleibt offen.`,
          );
        } else {
          diagnose.push('zustaendig_mehrdeutig');
          const namen = treffer
            .slice(0, MAX_GENANNTE_NAMEN)
            .map((t) => t.user.name)
            .join(', ');
          hinweise.push(
            `Mehrere Mitglieder passen zu „${eingabe.zustaendig}“ (${namen}` +
              `${treffer.length > MAX_GENANNTE_NAMEN ? ', …' : ''}); die Zuständigkeit bleibt offen.`,
          );
        }
      }

      const vorschlag: Vorschlag = {
        title: eingabe.titel,
        description: eingabe.beschreibung || null,
        akzeptanzkriterien: eingabe.akzeptanzkriterien ?? [],
        status: eingabe.status ?? TaskStatus.TODO,
        dueDate,
        assigneeId,
        zustaendig,
      };

      return {
        inhalt: JSON.stringify({
          ergebnis:
            'Dem Nutzer zur Bestätigung angezeigt. Gespeichert ist noch nichts.',
          // ==================================================================
          // WAS AUF DER KARTE STEHT - NICHT, WAS DAS MODELL GESCHICKT HAT
          // ==================================================================
          // In Produktion schrieb das Modell "fällig am 20.12.", waehrend die
          // Karte "Fällig: –" zeigte. Es kannte nur seine eigene Eingabe.
          // Jetzt sieht es das Ergebnis und kann es berichtigen. Ohne
          // Nutzer-ID: Der Name genuegt, die ID braucht nur der Dialog.
          angezeigt: {
            titel: vorschlag.title,
            faelligAm: vorschlag.dueDate,
            zustaendig: vorschlag.zustaendig,
          },
          hinweise,
        }),
        vorschlag,
        diagnose,
      };
    },
  });
}
