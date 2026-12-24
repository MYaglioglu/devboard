import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';

import { Oeffentlich } from '../auth/decorators/public.decorator';
import { HealthService } from './health.service';
import type { HealthStatus, LivenessStatus } from './health.service';

/**
 * Duenner Controller: nimmt HTTP entgegen, gibt weiter, antwortet.
 * Die einzige HTTP-Entscheidung hier ist der Statuscode.
 */
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  // Fuer den HEALTHCHECK im Image: laeuft der Prozess? Ohne Datenbank, siehe
  // HealthService.live(). Ohne Anmeldung, weil Docker keine Zugangsdaten hat.
  @Oeffentlich()
  @Get('live')
  live(): LivenessStatus {
    return this.healthService.live();
  }

  // Muss ohne Anmeldung erreichbar sein: Der Nachweis nach dem Deploy (ci.yml)
  // fragt diesen Endpoint von aussen ab und hat keine Zugangsdaten.
  @Oeffentlich()
  @Get()
  async check(): Promise<HealthStatus> {
    const result = await this.healthService.check();

    // 503 statt 200, wenn die Datenbank fehlt: Nur so kann ein Loadbalancer
    // oder Orchestrator die Instanz aus dem Verkehr nehmen. Ein Health-Check,
    // der immer 200 liefert, ist wertlos.
    if (result.status !== 'ok') {
      throw new ServiceUnavailableException(result);
    }

    return result;
  }
}
