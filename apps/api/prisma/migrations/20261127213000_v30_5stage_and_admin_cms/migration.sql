-- V30 Additive Migration: 5-Stage Vietnamese Articulation Hierarchy, 3D/4D Articulatory Cues, AI Live Voice Game Metrics & Admin 360 Child Profile Fields
ALTER TABLE "ChildProfile"
  ADD COLUMN IF NOT EXISTS "currentStage" TEXT NOT NULL DEFAULT 'STAGE_1_ARTICULATION',
  ADD COLUMN IF NOT EXISTS "focusPhonemePairs" TEXT[] NOT NULL DEFAULT ARRAY['l/n', 'tr/ch']::TEXT[],
  ADD COLUMN IF NOT EXISTS "guardianNotes" TEXT;

ALTER TABLE "Exercise"
  ADD COLUMN IF NOT EXISTS "curriculumStage" TEXT NOT NULL DEFAULT 'STAGE_3_WORD_POSITION',
  ADD COLUMN IF NOT EXISTS "phonologicalPair" TEXT NOT NULL DEFAULT 'other',
  ADD COLUMN IF NOT EXISTS "minimalPairText" TEXT,
  ADD COLUMN IF NOT EXISTS "articulatoryCue" JSONB,
  ADD COLUMN IF NOT EXISTS "dialoguePrompt" TEXT,
  ADD COLUMN IF NOT EXISTS "dialoguePromptAudio" TEXT;

ALTER TABLE "GameSession"
  ADD COLUMN IF NOT EXISTS "aiExactCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "aiCloseCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "aiRetryCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "curriculumStage" TEXT;

CREATE INDEX IF NOT EXISTS "Exercise_curriculumStage_phonologicalPair_idx"
  ON "Exercise"("curriculumStage", "phonologicalPair");
