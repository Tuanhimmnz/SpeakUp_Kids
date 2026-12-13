-- Performance & Retention Composite Indexes (Additive Migration)
DROP INDEX IF EXISTS "DailyProgress_childId_day_idx";

CREATE INDEX IF NOT EXISTS "ChildProfile_deletedAt_createdAt_idx"
  ON "ChildProfile"("deletedAt", "createdAt");

CREATE INDEX IF NOT EXISTS "ConsentEvent_childId_dataEpoch_createdAt_idx"
  ON "ConsentEvent"("childId", "dataEpoch", "createdAt");

CREATE INDEX IF NOT EXISTS "DailyProgress_childId_goalMet_day_idx"
  ON "DailyProgress"("childId", "goalMet", "day");

CREATE INDEX IF NOT EXISTS "ReviewItem_childId_box_dueAt_idx"
  ON "ReviewItem"("childId", "box", "dueAt");

CREATE INDEX IF NOT EXISTS "ReviewItem_exerciseId_idx"
  ON "ReviewItem"("exerciseId");

CREATE INDEX IF NOT EXISTS "PracticeSession_childId_createdAt_idx"
  ON "PracticeSession"("childId", "createdAt");

CREATE INDEX IF NOT EXISTS "PracticeSession_state_expiresAt_idx"
  ON "PracticeSession"("state", "expiresAt");

CREATE INDEX IF NOT EXISTS "PracticeAttempt_childId_dataEpoch_status_createdAt_idx"
  ON "PracticeAttempt"("childId", "dataEpoch", "status", "createdAt");

CREATE INDEX IF NOT EXISTS "PracticeAttempt_status_completedAt_idx"
  ON "PracticeAttempt"("status", "completedAt");

CREATE INDEX IF NOT EXISTS "PracticeAttempt_status_uploadDeadline_idx"
  ON "PracticeAttempt"("status", "uploadDeadline");

CREATE INDEX IF NOT EXISTS "VoiceSample_speakerId_word_kind_createdAt_idx"
  ON "VoiceSample"("speakerId", "word", "kind", "createdAt");

CREATE INDEX IF NOT EXISTS "VoiceSample_createdAt_idx"
  ON "VoiceSample"("createdAt");

CREATE INDEX IF NOT EXISTS "AuditEvent_createdAt_idx"
  ON "AuditEvent"("createdAt");

CREATE INDEX IF NOT EXISTS "SystemAuditEvent_action_targetId_createdAt_idx"
  ON "SystemAuditEvent"("action", "targetId", "createdAt");

CREATE INDEX IF NOT EXISTS "SystemAuditEvent_createdAt_idx"
  ON "SystemAuditEvent"("createdAt");

CREATE INDEX IF NOT EXISTS "AiGeneration_createdAt_idx"
  ON "AiGeneration"("createdAt");

CREATE INDEX IF NOT EXISTS "OtpChallenge_createdAt_idx"
  ON "OtpChallenge"("createdAt");

CREATE INDEX IF NOT EXISTS "EmailDeliveryLog_createdAt_idx"
  ON "EmailDeliveryLog"("createdAt");
