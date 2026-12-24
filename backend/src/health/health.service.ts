import { Injectable } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

export interface LivenessStatus {
  status: 'ok';
  uptimeSeconds: number;
}

export interface HealthStatus {
  status: 'ok' | 'degraded';
  uptimeSeconds: number;
  timestamp: string;
  checks: {
    database: 'up' | 'down';
  };
}

/**
 * Fachlogik des Health-Checks. Kennt kein HTTP.
 *
 * Unterscheidung, die in der Praxis wichtig ist:
 * - Liveness  = "laeuft der Prozess ueberhaupt?"  -> Neustart hilft
 * - Readiness = "kann er Anfragen bedienen?"      -> Neustart hilft NICHT,
 *   wenn die Datenbank weg ist. Solange nur Readiness rot ist, nimmt ein
 *   Loadbalancer die Instanz aus dem Verkehr, statt sie neu zu starten.
 *
 * `live()` beantwortet nur die erste Frage, `check()` auch die zweite.
 */
@Injectable()
export class HealthService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Fragt die Datenbank bewusst NICHT. Docker ruft das alle 30 Sekunden auf,
   * und jede Abfrage haelt die Datenbank bei Neon wach: Sie legt sich nur
   * schlafen, wenn minutenlang nichts kommt, und jede wache Stunde zaehlt
   * gegen das Kontingent.
   */
  live(): LivenessStatus {
    return { status: 'ok', uptimeSeconds: Math.round(process.uptime()) };
  }

  async check(): Promise<HealthStatus> {
    const databaseUp = await this.prisma.isReachable();

    return {
      status: databaseUp ? 'ok' : 'degraded',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      checks: {
        database: databaseUp ? 'up' : 'down',
      },
    };
  }
}
