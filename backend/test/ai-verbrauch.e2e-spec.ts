import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { randomInt, randomUUID } from 'node:crypto';

import { AiModule } from './../src/ai/ai.module';
import {
  AiUsageService,
  GrenzeErreicht,
  type GrenzGrund,
} from './../src/ai/ai-usage.service';
import type { Env } from './../src/config/env.schema';
import { AiUsageOutcome } from './../src/generated/prisma/enums';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';

/**
 * Die Grenzen des Board-Assistenten gegen eine echte Datenbank (ADR-022).
 *
 * ============================================================================
 * WARUM JEDER TEST SEINEN EIGENEN MONAT HAT
 * ============================================================================
 * Die globale Grenze zaehlt die Fragen ALLER Organisationen. In einer
 * gemeinsamen Testdatenbank haengt diese Zahl davon ab, was andere Suiten und
 * fruehere Laeufe gebucht haben - ein Test darauf waere gruen oder rot je nach
 * Vorgeschichte.
 *
 * Deshalb wird die Isolation HERGESTELLT: Jeder Lauf waehlt ein zufaelliges
 * Jahr weit in der Zukunft, jeder Test darin einen eigenen Monat, und
 * `jetzt` wird ausdruecklich uebergeben. Was die globale Zaehlung dann sieht,
 * hat genau dieser Test angelegt.
 *
 * Die Grenzwerte werden aus der Konfiguration gelesen, nicht abgeschrieben:
 * Sonst braeche der Test, sobald jemand `AI_DEMO_QUESTION_LIMIT` aendert.
 */
describe('Verbrauch des Board-Assistenten (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let verbrauch: AiUsageService;
  let grenzen: { global: number; demo: number; tokens: number };

  const lauf = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const orgName = (kennung: string) => `E2E KI ${kennung} ${lauf}`;

  // Ein Jahr, das kein anderer Test und keine echte Buchung je erreicht.
  const testjahr = randomInt(3000, 9000);
  let naechsterMonat = 0;
  /** Ein frischer Monat je Test: die Mitte seines 15. Tages, in UTC. */
  const eigenerMonat = (): Date => {
    const monat = naechsterMonat;
    naechsterMonat += 1;
    // Mehr als zwoelf Tests? Dann ins naechste Jahr weiter.
    return new Date(
      Date.UTC(testjahr + Math.floor(monat / 12), monat % 12, 15, 12),
    );
  };
  const monatDavor = (jetzt: Date): Date =>
    new Date(Date.UTC(jetzt.getUTCFullYear(), jetzt.getUTCMonth() - 1, 15, 12));

  let nutzerId: string;

  const legeOrgAn = async (
    kennung: string,
    isDemo = false,
  ): Promise<string> => {
    const org = await prisma.organization.create({
      data: { name: orgName(kennung), isDemo },
      select: { id: true },
    });
    return org.id;
  };

  /**
   * Viele Buchungen in EINER Anweisung. Seit ADR-023 liegt die globale
   * Grenze bei 1.000 Fragen; tausend einzelne `create` in einer Schleife
   * brauchten laenger als die 5 Sekunden, die Jest einem Test gibt. Den
   * Timeout zu erhoehen haette den Test nur langsamer gemacht - geprueft wird
   * ja die Zaehlung, nicht das Einfuegen.
   */
  const bucheViele = (
    anzahl: number,
    organizationId: string | null,
    jetzt: Date,
  ) =>
    prisma.aiUsage.createMany({
      data: Array.from({ length: anzahl }, () => ({
        organizationId,
        userId: null,
        feature: 'BOARD_ASSISTANT' as const,
        model: 'test-modell',
        inputTokens: 100,
        outputTokens: 20,
        steps: 1,
        outcome: AiUsageOutcome.OK,
        createdAt: jetzt,
      })),
    });

  /** Bucht direkt - so wie der Service es nach einer Frage tut. */
  const buche = (
    organizationId: string | null,
    jetzt: Date,
    werte: { inputTokens?: number; outputTokens?: number } = {},
  ) =>
    prisma.aiUsage.create({
      data: {
        organizationId,
        userId: null,
        feature: 'BOARD_ASSISTANT',
        model: 'test-modell',
        inputTokens: werte.inputTokens ?? 100,
        outputTokens: werte.outputTokens ?? 20,
        steps: 1,
        outcome: AiUsageOutcome.OK,
        createdAt: jetzt,
      },
    });

  /** Liefert den Grund der Ablehnung - oder `null`, wenn die Frage durfte. */
  const grundFuer = async (
    organizationId: string,
    jetzt: Date,
  ): Promise<GrenzGrund | null> => {
    try {
      await verbrauch.pruefeGrenzen(organizationId, jetzt);
      return null;
    } catch (fehler) {
      if (fehler instanceof GrenzeErreicht) {
        return fehler.grund;
      }
      throw fehler;
    }
  };

  beforeAll(async () => {
    const modul: TestingModule = await Test.createTestingModule({
      // AiModule ausdruecklich dazu: In AppModule haengt es erst ab
      // Scheibe 3, wenn es einen Endpoint gibt.
      imports: [AppModule, AiModule],
    }).compile();

    app = modul.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    verbrauch = app.get(AiUsageService);

    const config = app.get<ConfigService<Env, true>>(ConfigService);
    grenzen = {
      global: config.get('AI_MONTHLY_QUESTION_LIMIT_GLOBAL', { infer: true }),
      demo: config.get('AI_DEMO_QUESTION_LIMIT', { infer: true }),
      tokens: config.get('AI_MONTHLY_TOKEN_LIMIT_PER_ORG', { infer: true }),
    };

    const nutzer = await prisma.user.create({
      data: {
        email: `e2e-ki-${lauf}@example.com`,
        passwordHash: 'kein-echter-hash',
      },
      select: { id: true },
    });
    nutzerId = nutzer.id;
  });

  afterAll(async () => {
    // Erst die Buchungen: Mit SetNull blieben sie nach dem Loeschen der
    // Organisationen stehen - genau so, wie es fachlich gewollt ist, aber
    // nicht als Rueckstand eines Testlaufs.
    await prisma.aiUsage.deleteMany({
      where: {
        createdAt: {
          gte: new Date(Date.UTC(testjahr, 0, 1)),
          lt: new Date(Date.UTC(testjahr + 2, 0, 1)),
        },
      },
    });
    await prisma.organization.deleteMany({
      where: { name: { contains: ` ${lauf}` } },
    });
    await prisma.user.deleteMany({ where: { id: nutzerId } });
    await app.close();
  });

  describe('Token-Grenze einer normalen Organisation', () => {
    it('laesst die erste Frage durch', async () => {
      const org = await legeOrgAn('leer');

      expect(await grundFuer(org, eigenerMonat())).toBeNull();
    });

    it('laesst knapp unter der Grenze durch und lehnt genau an ihr ab', async () => {
      const jetzt = eigenerMonat();
      const org = await legeOrgAn('grenze');

      // Eingabe und Ausgabe zaehlen ZUSAMMEN - deshalb auf beide verteilt.
      await buche(org, jetzt, {
        inputTokens: grenzen.tokens - 101,
        outputTokens: 100,
      });
      expect(await grundFuer(org, jetzt)).toBeNull();

      await buche(org, jetzt, { inputTokens: 0, outputTokens: 1 });
      expect(await grundFuer(org, jetzt)).toBe('ORG_LIMIT');
    });

    it('beginnt im neuen Monat wieder bei null', async () => {
      const jetzt = eigenerMonat();
      const org = await legeOrgAn('monatswechsel');

      await buche(org, monatDavor(jetzt), { inputTokens: grenzen.tokens });

      expect(await grundFuer(org, monatDavor(jetzt))).toBe('ORG_LIMIT');
      expect(await grundFuer(org, jetzt)).toBeNull();
    });

    it('zaehlt den Verbrauch einer FREMDEN Organisation nicht mit', async () => {
      const jetzt = eigenerMonat();
      const eigene = await legeOrgAn('eigene');
      const fremde = await legeOrgAn('fremde');

      await buche(fremde, jetzt, { inputTokens: grenzen.tokens });

      expect(await grundFuer(fremde, jetzt)).toBe('ORG_LIMIT');
      expect(await grundFuer(eigene, jetzt)).toBeNull();
    });
  });

  describe('Demo-Organisation', () => {
    it('erlaubt genau die eingestellte Zahl an Fragen', async () => {
      const jetzt = eigenerMonat();
      const demo = await legeOrgAn('demo', true);

      for (let i = 0; i < grenzen.demo - 1; i += 1) {
        await buche(demo, jetzt);
      }
      // Die letzte erlaubte Frage ...
      expect(await grundFuer(demo, jetzt)).toBeNull();

      await buche(demo, jetzt);
      // ... und die erste zu viel.
      expect(await grundFuer(demo, jetzt)).toBe('DEMO_LIMIT');
    });

    it('zaehlt Fragen insgesamt, nicht je Monat', async () => {
      const jetzt = eigenerMonat();
      const demo = await legeOrgAn('demo-monate', true);

      for (let i = 0; i < grenzen.demo; i += 1) {
        await buche(demo, monatDavor(jetzt));
      }

      expect(await grundFuer(demo, jetzt)).toBe('DEMO_LIMIT');
    });

    it('zaehlt Fragen, keine Tokens', async () => {
      const jetzt = eigenerMonat();
      const demo = await legeOrgAn('demo-tokens', true);

      // Weit ueber der Token-Grenze, aber nur eine Frage.
      await buche(demo, jetzt, { inputTokens: grenzen.tokens * 2 });

      expect(await grundFuer(demo, jetzt)).toBeNull();
    });

    it('zeigt das verbleibende Kontingent an, nie negativ', async () => {
      const jetzt = eigenerMonat();
      const demo = await legeOrgAn('demo-anzeige', true);

      expect(await verbrauch.demoKontingent(demo)).toEqual({
        verbleibend: grenzen.demo,
        gesamt: grenzen.demo,
      });

      // Eine Frage mehr als erlaubt - moeglich durch zwei gleichzeitige
      // Anfragen, siehe Kommentar am Service.
      for (let i = 0; i < grenzen.demo + 1; i += 1) {
        await buche(demo, jetzt);
      }
      expect(await verbrauch.demoKontingent(demo)).toEqual({
        verbleibend: 0,
        gesamt: grenzen.demo,
      });
    });

    it('hat fuer normale Organisationen kein Kontingent zum Anzeigen', async () => {
      const org = await legeOrgAn('keine-anzeige');

      expect(await verbrauch.demoKontingent(org)).toBeNull();
    });
  });

  describe('globale Grenze', () => {
    /**
     * Der Bot-Fall aus ADR-022: Jede Organisation bleibt unter ihrer eigenen
     * Grenze, zusammen ueberschreiten sie die globale. Eine Grenze je Mandant
     * schuetzt die Mandanten voreinander - nicht den Betreiber vor allen
     * zusammen.
     */
    it('greift, obwohl jede Organisation unter ihrer Grenze ist', async () => {
      const jetzt = eigenerMonat();

      // Viele Demo-Organisationen mit je einer Frage - so sieht ein Bot aus,
      // der fuer jeden Versuch einen neuen Demo-Zugang holt.
      // `createManyAndReturn`: eine Anweisung statt tausend - aus demselben
      // Grund wie bei `bucheViele`.
      const orgs = (
        await prisma.organization.createManyAndReturn({
          data: Array.from({ length: grenzen.global }, (_, i) => ({
            name: orgName(`bot-${i}`),
            isDemo: true,
          })),
          select: { id: true },
        })
      ).map((org) => org.id);
      await prisma.aiUsage.createMany({
        data: orgs.map((organizationId) => ({
          organizationId,
          feature: 'BOARD_ASSISTANT' as const,
          model: 'test-modell',
          inputTokens: 100,
          outputTokens: 20,
          steps: 1,
          outcome: AiUsageOutcome.OK,
          createdAt: jetzt,
        })),
      });

      // Die naechste, ganz frische Demo-Organisation hat noch alle Fragen -
      // und darf trotzdem nicht mehr.
      const frisch = await legeOrgAn('bot-frisch', true);
      expect(await verbrauch.demoKontingent(frisch)).toEqual({
        verbleibend: grenzen.demo,
        gesamt: grenzen.demo,
      });
      expect(await grundFuer(frisch, jetzt)).toBe('GLOBAL_LIMIT');
    });

    it('zaehlt Buchungen geloeschter Organisationen weiter mit', async () => {
      const jetzt = eigenerMonat();
      const demo = await legeOrgAn('wird-geloescht', true);

      await buche(demo, jetzt);
      await bucheViele(grenzen.global - 1, null, jetzt);

      // So raeumt der Demo-Zugang auf (ADR-020). Mit Cascade verschwaende
      // die Buchung, der Monatszaehler saenke - und die globale Grenze waere
      // wieder offen.
      await prisma.organization.delete({ where: { id: demo } });

      const verwaist = await prisma.aiUsage.count({
        where: { organizationId: null, createdAt: jetzt },
      });
      expect(verwaist).toBe(grenzen.global);

      const andere = await legeOrgAn('nach-dem-loeschen');
      expect(await grundFuer(andere, jetzt)).toBe('GLOBAL_LIMIT');
    });

    it('geht vor der Grenze der Organisation', async () => {
      const jetzt = eigenerMonat();
      const demo = await legeOrgAn('reihenfolge', true);

      await bucheViele(grenzen.demo, demo, jetzt);
      await bucheViele(grenzen.global - grenzen.demo, null, jetzt);

      // Beide Grenzen sind erreicht. Gemeldet wird die globale - sie ist
      // die Auskunft, die fuer ALLE gilt.
      expect(await grundFuer(demo, jetzt)).toBe('GLOBAL_LIMIT');
    });
  });

  describe('Buchung', () => {
    it('speichert die Summen mit Zeitpunkt und Funktion', async () => {
      const jetzt = eigenerMonat();
      const org = await legeOrgAn('buchung');

      await verbrauch.bucheVerbrauch(
        {
          organizationId: org,
          userId: nutzerId,
          model: 'claude-haiku-5-5',
          inputTokens: 1234,
          outputTokens: 56,
          steps: 3,
          outcome: AiUsageOutcome.OK,
        },
        jetzt,
      );

      const zeile = await prisma.aiUsage.findFirstOrThrow({
        where: { organizationId: org },
      });
      expect(zeile).toMatchObject({
        userId: nutzerId,
        feature: 'BOARD_ASSISTANT',
        model: 'claude-haiku-5-5',
        inputTokens: 1234,
        outputTokens: 56,
        steps: 3,
        outcome: 'OK',
        createdAt: jetzt,
      });
    });

    it('zaehlt auch eine abgebrochene Frage gegen die Grenze', async () => {
      const jetzt = eigenerMonat();
      const org = await legeOrgAn('abbruch');

      // Abbruch nach zwei Schritten: Die Tokens sind trotzdem angefallen.
      await verbrauch.bucheVerbrauch(
        {
          organizationId: org,
          userId: nutzerId,
          model: 'claude-haiku-5-5',
          inputTokens: grenzen.tokens,
          outputTokens: 0,
          steps: 2,
          outcome: AiUsageOutcome.ERROR,
        },
        jetzt,
      );

      expect(await grundFuer(org, jetzt)).toBe('ORG_LIMIT');
    });

    it('lehnt negative Zahlen in der Datenbank ab', async () => {
      const jetzt = eigenerMonat();
      const org = await legeOrgAn('negativ');

      // Bewusst am Service vorbei: Die CHECK-Bedingung soll auch dann
      // greifen, wenn der Code einen Fehler hat.
      await expect(buche(org, jetzt, { inputTokens: -1 })).rejects.toThrow(
        /ai_usage_zahlen_nicht_negativ/,
      );
    });
  });
});
