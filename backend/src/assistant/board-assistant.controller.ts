import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';

import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AktuelleMitgliedschaft } from '../organizations/decorators/current-membership.decorator';
import { ORG_PARAM } from '../organizations/guards/membership.guard';
import type { AktiveMitgliedschaft } from '../organizations/guards/membership.guard';
import {
  BoardAssistantService,
  type AssistentAntwort,
  type AssistentStatus,
} from './board-assistant.service';

const projektIdSchema = z.uuid('Ungültige Projekt-ID');

/**
 * Der Body von POST .../assistant.
 *
 * Mindestens 3 Zeichen, damit ein versehentliches "?" nicht einen bezahlten
 * Aufruf ausloest. Hoechstens 1000, weil jedes Zeichen der Frage in JEDEM
 * Schritt erneut mitgeschickt wird - eine lange Frage kostet mehrfach.
 */
export const frageSchema = z.object({
  frage: z
    .string({ error: 'Bitte eine Frage eingeben.' })
    .trim()
    .min(3, 'Die Frage ist zu kurz.')
    .max(1000, 'Die Frage ist zu lang (höchstens 1000 Zeichen).'),
});
type FrageDto = z.infer<typeof frageSchema>;

/**
 * Strengere Grenze als die globale: Jede Anfrage kostet Geld.
 *
 * Sie zaehlt pro IP-ADRESSE, nicht pro Nutzer - ein Bot mit vielen Adressen
 * kommt daran vorbei. Deshalb ist sie Ergaenzung zu den Grenzen aus
 * Scheibe 2, nicht Schutz.
 */
const ASSISTENT_GRENZE = { limit: 10, ttl: 60_000 } as const;

/**
 * Der Board-Assistent eines Projekts (ADR-022).
 *
 * Wie bei den Aufgaben steht die Organisation im Pfad: Dort greift der
 * globale MitgliedschaftsGuard, bevor dieser Controller ueberhaupt erreicht
 * wird. Jedes Mitglied darf fragen - Lesen ist die Arbeit aller.
 */
@Controller(`organizations/:${ORG_PARAM}/projects/:projectId/assistant`)
export class BoardAssistantController {
  constructor(private readonly assistent: BoardAssistantService) {}

  /** POST /organizations/:orgId/projects/:projectId/assistant */
  @Post()
  // 200 statt 201: Es entsteht keine Ressource, die man abrufen koennte. Die
  // Buchung in `ai_usage` ist ein Nebenprodukt, nicht das Ergebnis.
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: ASSISTENT_GRENZE })
  async frage(
    @AktuelleMitgliedschaft() mitgliedschaft: AktiveMitgliedschaft,
    @Param('projectId', new ZodValidationPipe(projektIdSchema))
    projektId: string,
    @Body(new ZodValidationPipe(frageSchema)) daten: FrageDto,
  ): Promise<AssistentAntwort> {
    return this.assistent.beantworte({
      // Beide aus der Mitgliedschaft, die der Guard geprueft hat - nicht aus
      // dem Body. Der Body enthaelt nur die Frage.
      organizationId: mitgliedschaft.organizationId,
      userId: mitgliedschaft.userId,
      projectId: projektId,
      frage: daten.frage,
    });
  }

  /** GET /organizations/:orgId/projects/:projectId/assistant/status */
  @Get('status')
  // Haengt nur an der Organisation, nicht am Projekt - das Projekt im Pfad
  // haelt die Adresse neben der Frage-Route, damit das Frontend beide aus
  // demselben Ort zusammensetzt. Ein fremdes Projekt verraet hier nichts.
  async status(
    @AktuelleMitgliedschaft() mitgliedschaft: AktiveMitgliedschaft,
  ): Promise<AssistentStatus> {
    return this.assistent.status(mitgliedschaft.organizationId);
  }
}
