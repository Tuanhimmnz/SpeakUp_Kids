-- Milestones 4 & 6: Daily Path Duolingo Engine, Humane Streak, 5-Box Leitner Spaced Repetition, Ethnic Minority Learner Profile & Admin Voice Sample Studio

ALTER TABLE "ChildProfile" ADD COLUMN IF NOT EXISTS "dailyGoalMinutes" INTEGER NOT NULL DEFAULT 5;
ALTER TABLE "ChildProfile" ADD COLUMN IF NOT EXISTS "streakDays" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ChildProfile" ADD COLUMN IF NOT EXISTS "streakFreezes" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "ChildProfile" ADD COLUMN IF NOT EXISTS "lastStreakDate" DATE;
ALTER TABLE "ChildProfile" ADD COLUMN IF NOT EXISTS "learnerProfile" TEXT NOT NULL DEFAULT 'NORTH_STANDARD';

CREATE TABLE IF NOT EXISTS "DailyProgress" (
  "id" UUID NOT NULL,
  "childId" UUID NOT NULL,
  "day" DATE NOT NULL,
  "xp" INTEGER NOT NULL DEFAULT 0,
  "minutes" INTEGER NOT NULL DEFAULT 0,
  "lessonsCompleted" INTEGER NOT NULL DEFAULT 0,
  "goalMet" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DailyProgress_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DailyProgress_childId_fkey" FOREIGN KEY ("childId") REFERENCES "ChildProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "DailyProgress_childId_day_key"
  ON "DailyProgress"("childId", "day");

CREATE INDEX IF NOT EXISTS "DailyProgress_childId_day_idx"
  ON "DailyProgress"("childId", "day");

CREATE TABLE IF NOT EXISTS "ReviewItem" (
  "id" UUID NOT NULL,
  "childId" UUID NOT NULL,
  "exerciseId" UUID NOT NULL,
  "box" INTEGER NOT NULL DEFAULT 1,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "lastVerdict" TEXT,
  "reviewCount" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReviewItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReviewItem_childId_fkey" FOREIGN KEY ("childId") REFERENCES "ChildProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReviewItem_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ReviewItem_childId_exerciseId_key"
  ON "ReviewItem"("childId", "exerciseId");

CREATE INDEX IF NOT EXISTS "ReviewItem_childId_dueAt_idx"
  ON "ReviewItem"("childId", "dueAt");

CREATE TABLE IF NOT EXISTS "VoiceSample" (
  "id" UUID NOT NULL,
  "speakerId" TEXT NOT NULL,
  "word" TEXT NOT NULL,
  "pairGroup" TEXT NOT NULL DEFAULT 'l/n',
  "kind" TEXT NOT NULL,
  "objectKey" TEXT,
  "byteSize" INTEGER,
  "durationSeconds" DOUBLE PRECISION,
  "consentAt" TIMESTAMP(3) NOT NULL,
  "recordedById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VoiceSample_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "VoiceSample_speakerId_createdAt_idx"
  ON "VoiceSample"("speakerId", "createdAt");

CREATE INDEX IF NOT EXISTS "VoiceSample_pairGroup_kind_idx"
  ON "VoiceSample"("pairGroup", "kind");
