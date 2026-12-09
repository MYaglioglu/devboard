import { HttpStatus } from '@nestjs/common';

import { alsHttpAusnahme, LlmFehler, type LlmFehlerArt } from './llm-fehler';

describe('alsHttpAusnahme', () => {
  const faelle: Array<[LlmFehlerArt, HttpStatus]> = [
    ['nicht_konfiguriert', HttpStatus.SERVICE_UNAVAILABLE],
    ['budget_erschoepft', HttpStatus.SERVICE_UNAVAILABLE],
    ['ausgelastet', HttpStatus.SERVICE_UNAVAILABLE],
    ['zeitueberschreitung', HttpStatus.GATEWAY_TIMEOUT],
    ['nicht_erreichbar', HttpStatus.BAD_GATEWAY],
    ['anbieterfehler', HttpStatus.BAD_GATEWAY],
  ];

  it.each(faelle)('bildet %s auf %i ab', (art, status) => {
    expect(alsHttpAusnahme(new LlmFehler(art)).getStatus()).toBe(status);
  });

  it('antwortet nie mit 429 - das ist dem Kontingent des Nutzers vorbehalten', () => {
    // 429 loest im Frontend den Demo-Hinweis aus. Bremst der ANBIETER uns,
    // waere der Hinweis eine falsche Auskunft.
    for (const [art] of faelle) {
      expect(alsHttpAusnahme(new LlmFehler(art)).getStatus()).not.toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  });

  it('verraet nicht, ob der Key fehlt oder das Guthaben leer ist', () => {
    const ohneKey = alsHttpAusnahme(new LlmFehler('nicht_konfiguriert'));
    const ohneGeld = alsHttpAusnahme(new LlmFehler('budget_erschoepft'));

    expect(ohneKey.getResponse()).toEqual(ohneGeld.getResponse());
  });
});
