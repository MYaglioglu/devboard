import { monatsgrenzenUtc } from './ai-usage.service';

/**
 * Nur die reine Rechnung. Ob die Grenzen in der Datenbank richtig gezaehlt
 * werden, pruefen die Tests in `test/ai-verbrauch.e2e-spec.ts` gegen
 * PostgreSQL - mit einer nachgebauten Prisma-Attrappe wuerde dort nur
 * geprueft, dass die Attrappe tut, was man ihr gesagt hat.
 */
describe('monatsgrenzenUtc', () => {
  it('liefert Anfang dieses und Anfang des naechsten Monats', () => {
    const { von, bis } = monatsgrenzenUtc(new Date('2026-12-09T15:30:00Z'));

    expect(von.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(bis.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('rechnet den Jahreswechsel ohne Sonderfall', () => {
    const { von, bis } = monatsgrenzenUtc(new Date('2027-01-01T00:00:00Z'));

    // Genau Mitternacht am Ersten gehoert schon zum NEUEN Monat - passend
    // zum halboffenen Zeitraum [von, bis) in der Abfrage.
    expect(von.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(bis.toISOString()).toBe('2027-02-01T00:00:00.000Z');
  });

  it('zaehlt nach UTC, nicht nach deutscher Zeit', () => {
    // In Berlin ist es schon der 1. Dezember, 00:30 Uhr. Fuer die
    // Abrechnung ist es noch November - siehe Kommentar an der Funktion.
    const { von } = monatsgrenzenUtc(new Date('2026-11-30T23:30:00Z'));

    expect(von.toISOString()).toBe('2026-11-01T00:00:00.000Z');
  });

  it('kennt den Schalttag', () => {
    const { von, bis } = monatsgrenzenUtc(new Date('2028-02-29T12:00:00Z'));

    expect(von.toISOString()).toBe('2028-02-01T00:00:00.000Z');
    expect(bis.toISOString()).toBe('2028-03-01T00:00:00.000Z');
  });
});
