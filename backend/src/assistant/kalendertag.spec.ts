import {
  beginnDesFolgetages,
  beginnDesTages,
  kalendertag,
  wochentag,
} from './kalendertag';

/**
 * Die Faelle, an denen Datumsrechnung typischerweise scheitert: Winter- und
 * Sommerzeit, die beiden Umstellungstage, der Jahreswechsel und die Stunde,
 * in der Berlin schon einen Tag weiter ist als UTC.
 */
describe('kalendertag', () => {
  describe('beginnDesTages', () => {
    it.each([
      ['Winterzeit (UTC+1)', '2026-12-11', '2026-12-10T23:00:00.000Z'],
      ['Sommerzeit (UTC+2)', '2026-07-01', '2026-06-30T22:00:00.000Z'],
      // Am Tag der Umstellung beginnt der Tag noch in der ALTEN Zeit - die
      // Uhr springt erst um 2 Uhr.
      ['Umstellung auf Sommerzeit', '2026-03-29', '2026-03-28T23:00:00.000Z'],
      ['Tag danach', '2026-03-30', '2026-03-29T22:00:00.000Z'],
      ['Umstellung auf Winterzeit', '2026-10-25', '2026-10-24T22:00:00.000Z'],
      ['Tag danach', '2026-10-26', '2026-10-25T23:00:00.000Z'],
    ])('%s: %s beginnt um %s', (_fall, tag, erwartet) => {
      expect(beginnDesTages(tag).toISOString()).toBe(erwartet);
    });
  });

  it('rechnet den Folgetag ueber den Jahreswechsel', () => {
    expect(beginnDesFolgetages('2026-12-31').toISOString()).toBe(
      '2026-12-31T23:00:00.000Z',
    );
  });

  it('kennt den Tag, an dem Berlin schon weiter ist als UTC', () => {
    // 23:30 UTC ist in Berlin bereits 00:30 Uhr am naechsten Tag.
    expect(kalendertag(new Date('2026-12-11T23:30:00Z'))).toBe('2026-12-12');
  });

  it('nennt den Wochentag auf Deutsch', () => {
    expect(wochentag(new Date('2026-12-09T12:00:00Z'))).toBe('Mittwoch');
  });
});
