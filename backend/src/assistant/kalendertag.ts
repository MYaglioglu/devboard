/**
 * Kalendertage fuer den Board-Assistenten - die EINE Stelle, an der der
 * Assistent eine Zeitzone kennt.
 *
 * ============================================================================
 * WARUM HIER EINE ZEITZONE STEHT, OBWOHL DIE ZEITZONEN-ADR NOCH FEHLT
 * ============================================================================
 * ADR-022, Punkt 11: Werkzeuge arbeiten mit Datumsangaben (`YYYY-MM-DD`),
 * nicht mit Uhrzeiten. Ein Datum ist aber erst dann eine Abfrage, wenn
 * feststeht, WANN der Tag beginnt - und das haengt von der Zeitzone ab.
 * "Faellig bis Freitag" muss eine Aufgabe am Freitag um 23:30 Uhr Berliner
 * Zeit einschliessen, die in UTC schon am Samstag liegt.
 *
 * Gewaehlt ist Europe/Berlin, weil das Modell im Prompt dasselbe Datum in
 * derselben Zone bekommt: Sagt es "bis 2026-12-11", meint es den Tag, den es
 * als "Freitag" kennt. Die Zeitzonen-ADR (K.6) kann das aendern - dann hier,
 * an einer Stelle.
 *
 * Ohne Bibliothek: `Intl.DateTimeFormat` kennt die Zeitzonen-Datenbank
 * bereits. Eine Bibliothek wie date-fns-tz waere ein Paket fuer zwei
 * Funktionen.
 */
export const ASSISTENT_ZEITZONE = 'Europe/Berlin';

const TEILE = new Intl.DateTimeFormat('en-US', {
  timeZone: ASSISTENT_ZEITZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const WOCHENTAG = new Intl.DateTimeFormat('de-DE', {
  timeZone: ASSISTENT_ZEITZONE,
  weekday: 'long',
});

/** Die Uhrzeit-Teile eines Zeitpunkts, wie sie in Berlin abzulesen sind. */
function teileInZone(zeitpunkt: Date): Record<string, number> {
  const teile: Record<string, number> = {};
  for (const teil of TEILE.formatToParts(zeitpunkt)) {
    if (teil.type !== 'literal') {
      teile[teil.type] = Number(teil.value);
    }
  }
  return teile;
}

/** Wie weit Berlin zu diesem Zeitpunkt vor UTC liegt, in Millisekunden. */
function versatzMs(zeitpunkt: Date): number {
  const t = teileInZone(zeitpunkt);
  const alsWaereEsUtc = Date.UTC(
    t.year,
    t.month - 1,
    t.day,
    t.hour,
    t.minute,
    t.second,
  );
  // Millisekunden kennt formatToParts nicht - abschneiden, sonst stuende
  // ein Bruchteil einer Sekunde im Versatz.
  return alsWaereEsUtc - Math.floor(zeitpunkt.getTime() / 1000) * 1000;
}

/**
 * Der Kalendertag eines Zeitpunkts in Berlin, als `YYYY-MM-DD`.
 */
export function kalendertag(zeitpunkt: Date): string {
  const t = teileInZone(zeitpunkt);
  const zweistellig = (zahl: number) => String(zahl).padStart(2, '0');
  return `${t.year}-${zweistellig(t.month)}-${zweistellig(t.day)}`;
}

/** Der Wochentag eines Zeitpunkts in Berlin, ausgeschrieben ("Mittwoch"). */
export function wochentag(zeitpunkt: Date): string {
  return WOCHENTAG.format(zeitpunkt);
}

/**
 * Der Zeitpunkt, an dem ein Berliner Kalendertag beginnt.
 *
 * Zuerst wird Mitternacht UTC angenommen und um den Versatz verschoben. Der
 * Versatz wird danach am ERGEBNIS noch einmal bestimmt: An den Tagen der
 * Zeitumstellung ist er um Mitternacht ein anderer als einige Stunden
 * spaeter. Weil die Umstellung in Berlin nachts um 2 bzw. 3 Uhr liegt und
 * nicht um Mitternacht, genuegt diese eine Korrektur.
 */
export function beginnDesTages(tag: string): Date {
  const [jahr, monat, tagImMonat] = tag.split('-').map(Number);
  const mitternachtUtc = Date.UTC(jahr, monat - 1, tagImMonat);
  const ersteSchaetzung = mitternachtUtc - versatzMs(new Date(mitternachtUtc));
  return new Date(mitternachtUtc - versatzMs(new Date(ersteSchaetzung)));
}

/** Der Beginn des FOLGEtages - die obere, ausgeschlossene Grenze von "bis". */
export function beginnDesFolgetages(tag: string): Date {
  const [jahr, monat, tagImMonat] = tag.split('-').map(Number);
  // Date.UTC rechnet den 32. Dezember selbst in den 1. Januar um.
  const folgetag = new Date(Date.UTC(jahr, monat - 1, tagImMonat + 1));
  return beginnDesTages(folgetag.toISOString().slice(0, 10));
}
