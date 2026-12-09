import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';

import { AiUsageService } from './ai-usage.service';
import { AnthropicLlmClient } from './anthropic-llm.client';
import { DisabledLlmClient } from './disabled-llm.client';
import { LLM_CLIENT, type LlmClient } from './llm-client';
import type { Env } from '../config/env.schema';

/**
 * Waehlt den Client anhand der Konfiguration. Als eigene Funktion, damit sie
 * ohne Nest-Testmodul pruefbar ist.
 */
export function erzeugeLlmClient(
  env: Pick<Env, 'ANTHROPIC_API_KEY' | 'AI_MODEL'>,
): LlmClient {
  if (!env.ANTHROPIC_API_KEY) {
    return new DisabledLlmClient();
  }

  const sdk = new Anthropic({
    // Ausdruecklich uebergeben, nicht dem SDK ueberlassen: Ohne `apiKey`
    // sucht das SDK selbst weiter (Umgebung, angemeldetes Profil auf der
    // Maschine). Der Assistent soll aber genau dann laufen, wenn DIESE
    // Variable gesetzt ist - und sonst nicht.
    apiKey: env.ANTHROPIC_API_KEY,
    // Das SDK wiederholt Netz- und Serverfehler selbst (Standard: 2). Eine
    // Wiederholung reicht: Jede weitere verlaengert die Wartezeit des Nutzers,
    // und die Frist der ganzen Frage ist ohnehin begrenzt.
    maxRetries: 1,
  });

  return new AnthropicLlmClient(sdk.messages, env.AI_MODEL);
}

@Module({
  providers: [
    AiUsageService,
    {
      provide: LLM_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): LlmClient =>
        erzeugeLlmClient({
          ANTHROPIC_API_KEY: config.get('ANTHROPIC_API_KEY', { infer: true }),
          AI_MODEL: config.get('AI_MODEL', { infer: true }),
        }),
    },
  ],
  exports: [LLM_CLIENT, AiUsageService],
})
export class AiModule {}
