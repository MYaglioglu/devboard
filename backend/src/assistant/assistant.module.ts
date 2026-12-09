import { Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';
import { BoardAssistantController } from './board-assistant.controller';
import {
  ASSISTENT_UHR,
  BoardAssistantService,
  type Uhr,
} from './board-assistant.service';

/**
 * Der Board-Assistent als eigenes Fachmodul.
 *
 * Getrennt von `AiModule`: Dort liegt, was JEDE Funktion mit einem
 * Sprachmodell braucht (Client, Fehler, Verbrauch). Hier liegt, was nur der
 * Assistent braucht (Werkzeuge, Prompt, Schleife). Eine zweite Funktion -
 * etwa eine Zusammenfassung des Feeds - wuerde `AiModule` wiederverwenden,
 * ohne den Assistenten mitzuschleppen.
 */
@Module({
  imports: [AiModule],
  controllers: [BoardAssistantController],
  providers: [
    BoardAssistantService,
    { provide: ASSISTENT_UHR, useValue: (() => Date.now()) satisfies Uhr },
  ],
})
export class AssistantModule {}
