import Anthropic from '@anthropic-ai/sdk';
import { Logger } from '@nestjs/common';
import { z } from 'zod';

import {
  AnthropicConversation,
  AnthropicLlmClient,
  type AnthropicNachrichten,
} from './anthropic-llm.client';
import { FakeConversation } from './fake-llm.client';
import { LlmFehler } from './llm-fehler';
import type { LlmStepArgs } from './llm-client';

/*
 * Kein einziger Test hier spricht mit Anthropic. Das SDK wird an seiner
 * schmalsten Stelle ersetzt - `messages.create` -, und die Antworten werden
 * von Hand gebaut. Was dabei geprueft wird, ist UNSER Code: was wir schicken,
 * wie wir Antworten lesen, wie wir Fehler uebersetzen.
 */

function nachricht(
  stop_reason: Anthropic.StopReason | null,
  content: Anthropic.ContentBlock[],
  usage: Partial<Anthropic.Usage> = {},
): Anthropic.Message {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-5-5',
    container: null,
    diagnostics: null,
    stop_details: null,
    stop_sequence: null,
    stop_reason,
    content,
    usage: {
      cache_creation: null,
      cache_creation_input_tokens: null,
      cache_read_input_tokens: null,
      inference_geo: null,
      input_tokens: 120,
      output_tokens: 30,
      output_tokens_details: null,
      server_tool_use: null,
      service_tier: 'standard',
      speed: 'standard',
      ...usage,
    },
  };
}

const text = (t: string): Anthropic.TextBlock => ({
  type: 'text',
  text: t,
  citations: null,
});

const werkzeugaufruf = (
  id: string,
  input: Record<string, unknown>,
): Anthropic.ToolUseBlock => ({
  type: 'tool_use',
  id,
  name: 'aufgabenSuchen',
  input,
  caller: { type: 'direct' },
});

const denkblock: Anthropic.ThinkingBlock = {
  type: 'thinking',
  thinking: '',
  signature: 'sig',
};

const WERKZEUG = {
  name: 'aufgabenSuchen',
  description: 'Sucht Aufgaben in diesem Projekt.',
  inputSchema: z.object({ text: z.string().min(2).optional() }),
};

function aufbau(antwort: Anthropic.Message | Error) {
  const create = jest.fn<
    ReturnType<AnthropicNachrichten['create']>,
    Parameters<AnthropicNachrichten['create']>
  >();
  if (antwort instanceof Error) {
    create.mockRejectedValue(antwort);
  } else {
    create.mockResolvedValue(antwort);
  }
  const client = new AnthropicLlmClient({ create }, 'claude-haiku-5-5');
  const verlauf = client.startConversation('Was ist diese Woche faellig?');
  const args: LlmStepArgs = {
    system: 'Du bist der Assistent.',
    conversation: verlauf,
    tools: [WERKZEUG],
    maxTokens: 2000,
    timeoutMs: 12_345,
  };
  return { create, client, verlauf, args };
}

/** Der erste Aufruf von `create`: was wir an die API geschickt haben. */
function gesendet(create: jest.Mock) {
  const [params, optionen] = create.mock.calls[0] as Parameters<
    AnthropicNachrichten['create']
  >;
  return { params, optionen };
}

describe('AnthropicLlmClient', () => {
  beforeEach(() => {
    // Die Fehlerpfade loggen absichtlich. Im Testlauf ist das nur Rauschen.
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  describe('was an die API geht', () => {
    it('schickt Modell, Grenze, System, Verlauf und Timeout je Aufruf', async () => {
      const { create, client, args } = aufbau(
        nachricht('end_turn', [text('ok')]),
      );

      await client.step(args);

      const { params, optionen } = gesendet(create);
      expect(params).toMatchObject({
        model: 'claude-haiku-5-5',
        max_tokens: 2000,
        system: 'Du bist der Assistent.',
        output_config: { effort: 'low' },
        messages: [{ role: 'user', content: 'Was ist diese Woche faellig?' }],
      });
      // Millisekunden, und zwar die Restfrist, die die Schleife mitgibt.
      expect(optionen).toEqual({ timeout: 12_345 });
    });

    it('bietet Werkzeuge strikt an, mit einem Schema, das der strikte Modus versteht', async () => {
      const { create, client, args } = aufbau(
        nachricht('end_turn', [text('ok')]),
      );

      await client.step(args);

      const werkzeug = gesendet(create).params.tools?.[0];
      expect(werkzeug).toMatchObject({
        name: 'aufgabenSuchen',
        strict: true,
        input_schema: { type: 'object', additionalProperties: false },
      });
      // min(2) aus Zod ist fuer den strikten Modus entfernt - geprueft wird
      // es spaeter vom Service.
      expect(JSON.stringify(werkzeug)).not.toContain('minLength');
    });

    it('erzwingt kein Werkzeug (tool_choice bleibt auto)', async () => {
      const { create, client, args } = aufbau(
        nachricht('end_turn', [text('ok')]),
      );

      await client.step(args);

      expect(gesendet(create).params.tool_choice).toBeUndefined();
    });

    it('schickt ohne Werkzeuge kein leeres tools-Feld', async () => {
      const { create, client, args } = aufbau(
        nachricht('end_turn', [text('ok')]),
      );

      await client.step({ ...args, tools: [] });

      expect(gesendet(create).params.tools).toBeUndefined();
    });

    it('lehnt einen Verlauf ab, der nicht von diesem Client stammt', async () => {
      const { client, args } = aufbau(nachricht('end_turn', [text('ok')]));

      await expect(
        client.step({ ...args, conversation: new FakeConversation('x') }),
      ).rejects.toThrow(/AnthropicConversation/);
    });
  });

  describe('stop_reason wird vor dem Inhalt ausgewertet', () => {
    it('end_turn: nur die Textbloecke werden zur Antwort, Denkbloecke nicht', async () => {
      const { client, args } = aufbau(
        nachricht('end_turn', [
          denkblock,
          text('Drei Aufgaben '),
          text('sind faellig.'),
        ]),
      );

      const { result } = await client.step(args);

      expect(result).toEqual({
        kind: 'final',
        text: 'Drei Aufgaben sind faellig.',
      });
    });

    it('tool_use: liefert alle Werkzeugaufrufe mit ihrer id', async () => {
      const { client, args } = aufbau(
        nachricht('tool_use', [
          werkzeugaufruf('toolu_1', { text: 'login' }),
          werkzeugaufruf('toolu_2', { text: 'design' }),
        ]),
      );

      const { result } = await client.step(args);

      expect(result).toEqual({
        kind: 'tool_calls',
        calls: [
          { id: 'toolu_1', name: 'aufgabenSuchen', input: { text: 'login' } },
          { id: 'toolu_2', name: 'aufgabenSuchen', input: { text: 'design' } },
        ],
      });
    });

    it('max_tokens: unvollstaendig, auch wenn ein Werkzeugaufruf gueltig aussieht', async () => {
      // Genau der Fall, den man uebersieht, wenn man zuerst `content` liest.
      const { client, args } = aufbau(
        nachricht('max_tokens', [werkzeugaufruf('toolu_1', { text: 'lo' })]),
      );

      const { result } = await client.step(args);

      expect(result).toEqual({ kind: 'incomplete' });
    });

    it('refusal: abgelehnt', async () => {
      const { client, args } = aufbau(nachricht('refusal', []));

      expect((await client.step(args)).result).toEqual({ kind: 'refused' });
    });

    it.each(['pause_turn', 'stop_sequence', null] as const)(
      'unerwarteter Grund %s: unvollstaendig statt Absturz',
      async (grund) => {
        const { client, args } = aufbau(nachricht(grund, [text('?')]));

        expect((await client.step(args)).result).toEqual({
          kind: 'incomplete',
        });
      },
    );
  });

  describe('Verlauf', () => {
    it('uebernimmt die Antwort VOLLSTAENDIG, mit Denkblock', async () => {
      const antwort = nachricht('tool_use', [
        denkblock,
        werkzeugaufruf('toolu_1', {}),
      ]);
      const { client, args, verlauf } = aufbau(antwort);

      await client.step(args);

      expect(verlauf.messages.at(-1)).toEqual({
        role: 'assistant',
        content: antwort.content,
      });
    });

    it('haengt Werkzeugergebnisse in EINER Nachricht an, mit is_error', async () => {
      const { client, args, verlauf } = aufbau(
        nachricht('tool_use', [
          werkzeugaufruf('toolu_1', {}),
          werkzeugaufruf('toolu_2', {}),
        ]),
      );
      await client.step(args);

      verlauf.addToolResults([
        { id: 'toolu_2', content: 'faelligBis ist kein Datum', isError: true },
        { id: 'toolu_1', content: '3 Treffer' },
      ]);

      expect(verlauf.messages.at(-1)).toEqual({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_2',
            content: 'faelligBis ist kein Datum',
            is_error: true,
          },
          {
            type: 'tool_result',
            tool_use_id: 'toolu_1',
            content: '3 Treffer',
            is_error: false,
          },
        ],
      });
    });

    it('lehnt Ergebnisse ab, die nicht zu den Aufrufen passen', async () => {
      // Die API wuerde das beim NAECHSTEN Aufruf mit 400 ablehnen - dann sahe
      // es aus wie ein Anbieterfehler. Hier faellt es auf, wo es entsteht.
      const { client, args, verlauf } = aufbau(
        nachricht('tool_use', [
          werkzeugaufruf('toolu_1', {}),
          werkzeugaufruf('toolu_2', {}),
        ]),
      );
      await client.step(args);

      expect(() =>
        verlauf.addToolResults([{ id: 'toolu_1', content: 'nur eins' }]),
      ).toThrow(/passen nicht/);
    });

    it('lehnt Ergebnisse ab, wenn gar kein Werkzeug angefordert war', () => {
      const verlauf = new AnthropicConversation('Frage');

      expect(() => verlauf.addToolResults([{ id: 'x', content: '' }])).toThrow(
        /passen nicht/,
      );
    });
  });

  describe('Verbrauch', () => {
    it('meldet Ein- und Ausgabe-Tokens', async () => {
      const { client, args } = aufbau(nachricht('end_turn', [text('ok')]));

      expect((await client.step(args)).usage).toEqual({
        inputTokens: 120,
        outputTokens: 30,
      });
    });

    it('zaehlt gecachte Eingabe mit, damit die Buchung nicht still zu niedrig wird', async () => {
      const { client, args } = aufbau(
        nachricht('end_turn', [text('ok')], {
          cache_creation_input_tokens: 50,
          cache_read_input_tokens: 400,
        }),
      );

      expect((await client.step(args)).usage.inputTokens).toBe(570);
    });
  });

  describe('Fehleruebersetzung', () => {
    const kopf = new Headers({ 'request-id': 'req_test' });
    const koerper = (type: string, error_code?: string) => ({
      type: 'error',
      error: {
        type,
        message: 'Text, der sich aendern darf',
        ...(error_code ? { details: { error_code } } : {}),
      },
    });

    it.each<[string, Error, string]>([
      [
        'Zeitueberschreitung',
        new Anthropic.APIConnectionTimeoutError(),
        'zeitueberschreitung',
      ],
      [
        'keine Verbindung',
        new Anthropic.APIConnectionError({ message: 'ECONNREFUSED' }),
        'nicht_erreichbar',
      ],
      [
        'ungueltiger Key (401)',
        new Anthropic.AuthenticationError(
          401,
          koerper('authentication_error'),
          undefined,
          kopf,
        ),
        'nicht_konfiguriert',
      ],
      [
        'Key ohne Berechtigung (403)',
        new Anthropic.PermissionDeniedError(
          403,
          koerper('permission_error'),
          undefined,
          kopf,
        ),
        'nicht_konfiguriert',
      ],
      [
        'Guthaben leer (402)',
        new Anthropic.PaymentRequiredError(
          402,
          koerper('billing_error'),
          undefined,
          kopf,
        ),
        'budget_erschoepft',
      ],
      [
        'Ausgabenlimit erreicht (429 mit Code)',
        new Anthropic.RateLimitError(
          429,
          koerper('rate_limit_error', 'enforced_spend_limit_reached'),
          undefined,
          kopf,
        ),
        'budget_erschoepft',
      ],
      [
        'Rate Limit (429 ohne Code)',
        new Anthropic.RateLimitError(
          429,
          koerper('rate_limit_error'),
          undefined,
          kopf,
        ),
        'ausgelastet',
      ],
      [
        'ueberlastet (529)',
        new Anthropic.OverloadedError(
          529,
          koerper('overloaded_error'),
          undefined,
          kopf,
        ),
        'ausgelastet',
      ],
      [
        'Gateway-Timeout beim Anbieter (504)',
        new Anthropic.GatewayTimeoutError(
          504,
          koerper('timeout_error'),
          undefined,
          kopf,
        ),
        'zeitueberschreitung',
      ],
      [
        'ungueltige Anfrage (400)',
        new Anthropic.BadRequestError(
          400,
          koerper('invalid_request_error'),
          undefined,
          kopf,
        ),
        'anbieterfehler',
      ],
      [
        'Serverfehler (500)',
        new Anthropic.InternalServerError(
          500,
          koerper('api_error'),
          undefined,
          kopf,
        ),
        'anbieterfehler',
      ],
    ])('%s -> %s', async (_fall, fehler, art) => {
      const { client, args } = aufbau(fehler);

      const ergebnis = client.step(args);

      await expect(ergebnis).rejects.toBeInstanceOf(LlmFehler);
      await expect(ergebnis).rejects.toMatchObject({ art });
    });

    it('reicht einen Fehler, der nicht vom Anbieter kommt, unveraendert weiter', async () => {
      // Ein Programmierfehler darf nicht als "Anbieter hat ein Problem"
      // getarnt werden.
      const eigener = new TypeError('kaputt');
      const { client, args } = aufbau(eigener);

      await expect(client.step(args)).rejects.toBe(eigener);
    });

    it('protokolliert Status, Code und Request-ID, aber keinen Inhalt', async () => {
      const log = jest.spyOn(Logger.prototype, 'error');
      const { client, args } = aufbau(
        new Anthropic.RateLimitError(
          429,
          koerper('rate_limit_error', 'enforced_spend_limit_reached'),
          undefined,
          kopf,
        ),
      );

      await expect(client.step(args)).rejects.toBeInstanceOf(LlmFehler);

      const zeile = String(log.mock.calls[0]?.[0]);
      expect(zeile).toContain('enforced_spend_limit_reached');
      expect(zeile).toContain('req_test');
      expect(zeile).not.toContain('Text, der sich aendern darf');
      expect(zeile).not.toContain('Was ist diese Woche faellig');
    });

    it('haengt bei einem Fehler nichts an den Verlauf an', async () => {
      const { client, args, verlauf } = aufbau(
        new Anthropic.APIConnectionTimeoutError(),
      );

      await expect(client.step(args)).rejects.toBeInstanceOf(LlmFehler);

      expect(verlauf.messages).toHaveLength(1);
    });
  });
});
