import { z } from 'zod';

import { FakeConversation, FakeLlmClient } from './fake-llm.client';
import type { LlmStepArgs } from './llm-client';

function schritt(
  conversation: FakeConversation,
  ueberschreiben: Partial<LlmStepArgs> = {},
): LlmStepArgs {
  return {
    system: 'System',
    conversation,
    tools: [
      {
        name: 'aufgabenSuchen',
        description: 'sucht',
        inputSchema: z.object({}),
      },
    ],
    maxTokens: 2000,
    timeoutMs: 15_000,
    ...ueberschreiben,
  };
}

describe('FakeLlmClient', () => {
  it('spielt das Drehbuch in seiner Reihenfolge ab', async () => {
    const fake = new FakeLlmClient([
      {
        result: {
          kind: 'tool_calls',
          calls: [{ id: 'a', name: 'aufgabenSuchen', input: {} }],
        },
      },
      {
        result: { kind: 'final', text: 'fertig' },
        usage: { inputTokens: 7, outputTokens: 3 },
      },
    ]);
    const verlauf = fake.startConversation('Frage');

    const erster = await fake.step(schritt(verlauf));
    const zweiter = await fake.step(schritt(verlauf));

    expect(erster.result.kind).toBe('tool_calls');
    expect(zweiter).toEqual({
      result: { kind: 'final', text: 'fertig' },
      usage: { inputTokens: 7, outputTokens: 3 },
    });
  });

  it('zeichnet auf, welche Werkzeugergebnisse das Modell in jedem Schritt gesehen hat', async () => {
    const fake = new FakeLlmClient([
      { result: { kind: 'tool_calls', calls: [] } },
      { result: { kind: 'final', text: '' } },
    ]);
    const verlauf = fake.startConversation('Frage');

    await fake.step(schritt(verlauf));
    verlauf.addToolResults([{ id: 'a', content: 'Treffer' }]);
    await fake.step(schritt(verlauf, { timeoutMs: 9_000 }));

    expect(fake.aufrufe[0].werkzeugergebnisse).toEqual([]);
    expect(fake.aufrufe[1].werkzeugergebnisse).toEqual([
      { id: 'a', content: 'Treffer' },
    ]);
    expect(fake.aufrufe[1].timeoutMs).toBe(9_000);
    expect(fake.aufrufe[1].werkzeuge).toEqual(['aufgabenSuchen']);
  });

  it('wirft einen Fehler aus dem Drehbuch', async () => {
    const fake = new FakeLlmClient([
      { fehler: new Error('Zeitueberschreitung') },
    ]);

    await expect(
      fake.step(schritt(fake.startConversation('Frage'))),
    ).rejects.toThrow('Zeitueberschreitung');
  });

  it('meldet ein Drehbuch, das zu frueh endet, statt etwas zu erfinden', async () => {
    const fake = new FakeLlmClient([]);

    await expect(
      fake.step(schritt(fake.startConversation('Frage'))),
    ).rejects.toThrow(/Drehbuch zu Ende/);
  });
});
