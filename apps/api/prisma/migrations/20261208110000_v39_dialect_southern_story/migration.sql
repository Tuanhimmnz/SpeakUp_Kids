-- V39: Add regional dialect mode on ChildProfile + Southern studio audio & interactive story branches on Exercise
ALTER TABLE "ChildProfile" ADD COLUMN IF NOT EXISTS "dialectMode" TEXT NOT NULL DEFAULT 'STANDARD_SCHOOL';
ALTER TABLE "Exercise" ADD COLUMN IF NOT EXISTS "southernModelAudio" TEXT;
ALTER TABLE "Exercise" ADD COLUMN IF NOT EXISTS "storyBranches" JSONB;
