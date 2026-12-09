import { AnthropicLlmClient } from './anthropic-llm.client';
import { erzeugeLlmClient } from './ai.module';
import { DisabledLlmClient } from './disabled-llm.client';
import { LlmFehler } from './llm-fehler';

describe('erzeugeLlmClient', () => {
  it('ist ohne Key aus', () => {
    const client = erzeugeLlmClient({
      ANTHROPIC_API_KEY: undefined,
      AI_MODEL: 'claude-haiku-5-5',
    });

    expect(client).toBeInstanceOf(DisabledLlmClient);
    expect(client.isEnabled()).toBe(false);
  });

  it('nimmt mit Key den echten Client - ohne ihn aufzurufen', () => {
    const client = erzeugeLlmClient({
      ANTHROPIC_API_KEY: 'sk-ant-test-nicht-echt',
      AI_MODEL: 'claude-haiku-5-5',
    });

    expect(client).toBeInstanceOf(AnthropicLlmClient);
    expect(client.isEnabled()).toBe(true);
  });
});

describe('DisabledLlmClient', () => {
  it('wirft beim Aufruf, statt still nichts zu liefern', async () => {
    const client = new DisabledLlmClient();

    expect(() => client.startConversation()).toThrow(LlmFehler);
    await expect(client.step()).rejects.toMatchObject({
      art: 'nicht_konfiguriert',
    });
  });
});
