-- ============================================================================
-- VERBRAUCH DES BOARD-ASSISTENTEN (ADR-022, Scheibe 2)
-- ============================================================================
-- Eine neue, leere Tabelle: keine Bestandsdaten, keine Sperre auf
-- vorhandenen Tabellen. Die Fremdschluessel lesen `organizations` und
-- `users` nur.
--
-- Beide Fremdschluessel mit ON DELETE SET NULL statt CASCADE - der Grund
-- steht bei `AiUsage.organizationId` in schema.prisma: Geloeschte
-- Demo-Organisationen sollen weiter in der globalen Grenze zaehlen.

-- CreateEnum
CREATE TYPE "ai_feature" AS ENUM ('BOARD_ASSISTANT');

-- CreateEnum
CREATE TYPE "ai_usage_outcome" AS ENUM ('OK', 'INCOMPLETE', 'REFUSED', 'STEP_LIMIT', 'TIMEOUT', 'ERROR');

-- CreateTable
CREATE TABLE "ai_usage" (
    "id" UUID NOT NULL,
    "organizationId" UUID,
    "userId" UUID,
    "feature" "ai_feature" NOT NULL,
    "model" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL,
    "outputTokens" INTEGER NOT NULL,
    "steps" INTEGER NOT NULL,
    "outcome" "ai_usage_outcome" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_usage_organizationId_createdAt_idx" ON "ai_usage"("organizationId", "createdAt");

-- AddForeignKey
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Von Hand ergaenzt: Prisma kennt keine CHECK-Bedingungen, laesst sie aber
-- stehen. Negative Zahlen kann der Code nicht erzeugen - die Bedingung
-- schuetzt davor, dass ein Fehler im Code die Monatssumme still VERKLEINERT
-- und damit eine Grenze aushebelt. Dieselbe Haltung wie beim
-- zusammengesetzten Fremdschluessel aus ADR-021: Was die Datenbank
-- ausschliessen kann, haengt nicht an der Sorgfalt des Codes.
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_zahlen_nicht_negativ"
    CHECK ("inputTokens" >= 0 AND "outputTokens" >= 0 AND "steps" >= 0);
