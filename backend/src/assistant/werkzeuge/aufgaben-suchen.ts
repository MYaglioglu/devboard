import { z } from 'zod';

import type { Prisma } from '../../generated/prisma/client';
import { TaskStatus } from '../../generated/prisma/enums';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  beginnDesFolgetages,
  beginnDesTages,
  kalendertag,
} from '../kalendertag';
import { definiereWerkzeug, type Werkzeug } from '../werkzeug';

/** Mehr Treffer bekommt das Modell nie - sie kosten Tokens und Daten. */
export const MAX_TREFFER = 20;

const datum = z.iso.date({ error: 'Datum im Format JJJJ-MM-TT erwartet' });

/**
 * Die Parameter von `aufgabenSuchen`. Alle duerfen null sein: "Was ist offen?" braucht
 * nur `status`, "Was hat Max?" nur `zustaendig`.
 *
 * Kein Parameter fuer Organisation oder Projekt - siehe `WerkzeugKontext`.
 * Kein Parameter fuer IDs - das Modell soll keine erfinden koennen (ADR-022,
 * verworfene Alternativen).
 */
// `strictObject` statt `object`: Ein unbekanntes Feld ist ein FEHLER, kein
// stilles Weglassen. `z.object` entfernt fremde Felder ohne Meldung - ein
// mitgeschicktes `organizationId` waere damit zwar wirkungslos, aber das
// Modell erfuehre nie, dass es so etwas gar nicht gibt. Und die eigene
// Pruefung sagt jetzt dasselbe wie `additionalProperties: false` beim
// Anbieter. Gefunden hat das ein Test, nicht das Nachdenken.
export const aufgabenSuchenSchema = z
  .strictObject({
    text: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .nullish()
      .describe(
        'Stichwort; gesucht in Titel und Beschreibung, ohne Groß- und Kleinschreibung.',
      ),
    status: z
      .enum(TaskStatus)
      .nullish()
      .describe('TODO = offen, IN_PROGRESS = in Arbeit, DONE = erledigt.'),
    zustaendig: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .nullish()
      .describe('Name oder Teil des Namens der zuständigen Person.'),
    faelligVon: datum
      .nullish()
      .describe('Fällig an oder nach diesem Tag (JJJJ-MM-TT).'),
    faelligBis: datum
      .nullish()
      .describe('Fällig an oder vor diesem Tag (JJJJ-MM-TT), einschließlich.'),
  })
  // Datumszeichenketten im Format JJJJ-MM-TT lassen sich als Text vergleichen.
  .refine(
    (e) => !e.faelligVon || !e.faelligBis || e.faelligVon <= e.faelligBis,
    {
      message: 'faelligVon liegt nach faelligBis',
      path: ['faelligVon'],
    },
  );

/** Ein Treffer, wie ihn das Modell sieht - und mehr nicht. */
interface Treffer {
  titel: string;
  status: TaskStatus;
  faelligAm: string | null;
  zustaendig: string | null;
}

/**
 * Das Lese-Werkzeug des Assistenten (Scheibe 3).
 *
 * Bewusst eine Stichwortsuche (`contains`), keine Vektorsuche: "Nachschlagen
 * vor der Antwort" ja, RAG mit Embeddings nein (ADR-022). Sucht jemand
 * "Anmeldung" und die Aufgabe heisst "Login", findet das Werkzeug nichts -
 * das Modell kann dann mit einem anderen Stichwort erneut suchen.
 */
export function aufgabenSuchen(prisma: PrismaService): Werkzeug {
  return definiereWerkzeug({
    name: 'aufgabenSuchen',
    beschreibung:
      'Sucht Aufgaben im aktuellen Projekt. Alle Filter sind optional und werden kombiniert. ' +
      `Liefert höchstens ${MAX_TREFFER} Treffer mit Titel, Status, Fälligkeit und zuständiger Person.`,
    schema: aufgabenSuchenSchema,
    async ausfuehren(eingabe, kontext) {
      const where: Prisma.TaskWhereInput = {
        // ======================================================================
        // DER MANDANTENFILTER - AUS DEM KONTEXT, NIE AUS DER EINGABE
        // ======================================================================
        // Beide Werte stehen in der WHERE-Bedingung, wie seit Sprint 2 bei
        // jeder Abfrage. `organizationId` liegt seit ADR-021 auf `tasks`
        // selbst; `projectId` begrenzt auf das Projekt, das der Fragende
        // gerade ansieht. Fehlte eines davon, saehe das Modell fremde
        // Aufgaben - der E2E-Test zur Mandantentrennung und die
        // Mutationsprobe in 12_TESTING.md bewachen genau diese zwei Zeilen.
        organizationId: kontext.organizationId,
        projectId: kontext.projectId,
      };

      if (eingabe.text) {
        where.OR = [
          { title: { contains: eingabe.text, mode: 'insensitive' } },
          { description: { contains: eingabe.text, mode: 'insensitive' } },
        ];
      }
      if (eingabe.status) {
        where.status = eingabe.status;
      }
      if (eingabe.zustaendig) {
        where.assignee = {
          user: { name: { contains: eingabe.zustaendig, mode: 'insensitive' } },
        };
      }
      if (eingabe.faelligVon || eingabe.faelligBis) {
        // Halboffen wie im Kalender: `bis` ist der Beginn des FOLGEtages,
        // ausgeschlossen. So gehoert eine Aufgabe um 23:59 Uhr dazu, eine um
        // 00:00 Uhr am naechsten Tag nicht - ohne `23:59:59.999`-Kruecke.
        where.dueDate = {
          ...(eingabe.faelligVon && {
            gte: beginnDesTages(eingabe.faelligVon),
          }),
          ...(eingabe.faelligBis && {
            lt: beginnDesFolgetages(eingabe.faelligBis),
          }),
        };
      }

      const zeilen = await prisma.task.findMany({
        where,
        // Eine Zeile MEHR als gezeigt wird - so ist bekannt, ob es weitere
        // gibt, ohne ein zweites `count`.
        take: MAX_TREFFER + 1,
        orderBy: [
          { dueDate: { sort: 'asc', nulls: 'last' } },
          { title: 'asc' },
          // Eindeutige letzte Spalte: Sonst waere die Reihenfolge bei
          // gleichem Titel und Termin von Lauf zu Lauf verschieden.
          { id: 'asc' },
        ],
        // Nur die Felder aus ADR-022, Punkt 8. KEINE IDs, KEINE E-Mail:
        // `select` statt `include`, damit kein Feld "aus Versehen" mitkommt.
        select: {
          title: true,
          status: true,
          dueDate: true,
          assignee: { select: { user: { select: { name: true } } } },
        },
      });

      const treffer: Treffer[] = zeilen.slice(0, MAX_TREFFER).map((z) => ({
        titel: z.title,
        status: z.status,
        faelligAm: z.dueDate ? kalendertag(z.dueDate) : null,
        // Ohne gepflegten Namen bleibt die Person namenlos - ihre E-Mail als
        // Ersatz wuerde gegen ADR-022, Punkt 8 verstossen.
        zustaendig: z.assignee
          ? (z.assignee.user.name ?? 'ein Mitglied ohne Namen')
          : null,
      }));

      // JSON statt Fliesstext: Ein Titel ist DATEN. Als JSON-Zeichenkette
      // steht er in Anfuehrungszeichen und kann nicht so tun, als sei er der
      // naechste Absatz einer Anweisung (indirekte Prompt-Injection,
      // ADR-022, Punkt 9). Ein sicherer Schutz ist das nicht - getragen wird
      // die Sicherheit davon, dass dieses Werkzeug nur lesen kann.
      return {
        inhalt: JSON.stringify({
          treffer,
          weitereTreffer: zeilen.length > MAX_TREFFER,
        }),
      };
    },
  });
}
