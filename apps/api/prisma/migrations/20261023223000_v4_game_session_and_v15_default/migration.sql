-- Additive migration for G9: Speech Games (GameSession) and V-15 fix (Exercise.approvalTier default 'DRAFT')

ALTER TABLE "Exercise"
  ALTER COLUMN "approvalTier" SET DEFAULT 'DRAFT';

UPDATE "Exercise"
SET "approvalTier" = 'DRAFT'
WHERE "approved" = false
  AND "status" = 'DRAFT'
  AND "approvalTier" = 'REVIEWED';

CREATE TABLE IF NOT EXISTS "GameSession" (
  "id" UUID NOT NULL,
  "childId" UUID NOT NULL,
  "dataEpoch" INTEGER NOT NULL,
  "clientSessionKey" UUID NOT NULL,
  "gameType" TEXT NOT NULL,
  "mode" TEXT NOT NULL,
  "targetsSeen" INTEGER NOT NULL DEFAULT 0,
  "targetsCompleted" INTEGER NOT NULL DEFAULT 0,
  "starsEarned" INTEGER NOT NULL DEFAULT 0,
  "soloVoiceTriggers" INTEGER NOT NULL DEFAULT 0,
  "adultExactCount" INTEGER NOT NULL DEFAULT 0,
  "adultCloseCount" INTEGER NOT NULL DEFAULT 0,
  "adultRetryCount" INTEGER NOT NULL DEFAULT 0,
  "techIssueCount" INTEGER NOT NULL DEFAULT 0,
  "durationSec" INTEGER NOT NULL DEFAULT 0,
  "completed" BOOLEAN NOT NULL DEFAULT false,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "GameSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GameSession_childId_fkey" FOREIGN KEY ("childId") REFERENCES "ChildProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "GameSession_childId_clientSessionKey_key"
  ON "GameSession"("childId", "clientSessionKey");

CREATE INDEX IF NOT EXISTS "GameSession_childId_dataEpoch_startedAt_idx"
  ON "GameSession"("childId", "dataEpoch", "startedAt");
