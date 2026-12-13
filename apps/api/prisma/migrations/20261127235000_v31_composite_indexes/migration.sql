-- V31 Composite Indexes for Master Admin CMS 360°, 5-Stage Curriculum & Child Attempt Queries
CREATE INDEX IF NOT EXISTS "ChildProfile_currentStage_deletedAt_idx" ON "ChildProfile"("currentStage", "deletedAt");
CREATE INDEX IF NOT EXISTS "Exercise_curriculumStage_phonologicalPair_idx" ON "Exercise"("curriculumStage", "phonologicalPair");
CREATE INDEX IF NOT EXISTS "Exercise_curriculumStage_status_idx" ON "Exercise"("curriculumStage", "status");
CREATE INDEX IF NOT EXISTS "PracticeSession_createdAt_idx" ON "PracticeSession"("createdAt");
CREATE INDEX IF NOT EXISTS "PracticeAttempt_childId_dataEpoch_createdAt_idx" ON "PracticeAttempt"("childId", "dataEpoch", "createdAt");
CREATE INDEX IF NOT EXISTS "GameSession_startedAt_idx" ON "GameSession"("startedAt");
