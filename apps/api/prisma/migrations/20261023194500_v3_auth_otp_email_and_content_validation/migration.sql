-- Additive migration for V3: Email OTP, SMTP Delivery Log, and Content Validation/Human Sampling
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "emailOtpEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "pendingEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lockedUntil" TIMESTAMP(3);

ALTER TABLE "Exercise"
  ADD COLUMN IF NOT EXISTS "sampleBatchId" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewedById" UUID,
  ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reviewDecision" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewNotes" TEXT;

CREATE INDEX IF NOT EXISTS "Exercise_status_approvalTier_sampleBatchId_idx"
  ON "Exercise"("status", "approvalTier", "sampleBatchId");

CREATE TABLE IF NOT EXISTS "OtpChallenge" (
  "id" UUID NOT NULL,
  "userId" UUID,
  "emailHash" TEXT NOT NULL,
  "recipientMasked" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "codeHmac" TEXT NOT NULL,
  "salt" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "supersededAt" TIMESTAMP(3),
  "ipHash" TEXT,
  "targetEmail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OtpChallenge_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "OtpChallenge_emailHash_purpose_createdAt_idx"
  ON "OtpChallenge"("emailHash", "purpose", "createdAt");

CREATE INDEX IF NOT EXISTS "OtpChallenge_userId_purpose_createdAt_idx"
  ON "OtpChallenge"("userId", "purpose", "createdAt");

CREATE TABLE IF NOT EXISTS "EmailDeliveryLog" (
  "id" UUID NOT NULL,
  "purpose" TEXT NOT NULL,
  "recipientMasked" TEXT NOT NULL,
  "recipientHash" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "providerMessageId" TEXT,
  "errorCode" TEXT,
  "attempt" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sentAt" TIMESTAMP(3),
  CONSTRAINT "EmailDeliveryLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "EmailDeliveryLog_status_purpose_createdAt_idx"
  ON "EmailDeliveryLog"("status", "purpose", "createdAt");

CREATE INDEX IF NOT EXISTS "EmailDeliveryLog_recipientHash_createdAt_idx"
  ON "EmailDeliveryLog"("recipientHash", "createdAt");

CREATE TABLE IF NOT EXISTS "ContentSampleBatch" (
  "id" UUID NOT NULL,
  "batchKey" TEXT NOT NULL,
  "batchIndex" INTEGER NOT NULL,
  "totalInBatch" INTEGER NOT NULL DEFAULT 500,
  "sampleSize" INTEGER NOT NULL DEFAULT 50,
  "sampledSlugs" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "status" TEXT NOT NULL DEFAULT 'PENDING_HUMAN_SAMPLE',
  "sampleResults" JSONB NOT NULL DEFAULT '{}'::JSONB,
  "errorCount" INTEGER NOT NULL DEFAULT 0,
  "reviewerId" UUID,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ContentSampleBatch_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ContentSampleBatch_batchKey_key"
  ON "ContentSampleBatch"("batchKey");

-- Downgrade machine-generated exercises that do not have a human reviewerId to VALIDATED (approved = false)
UPDATE "Exercise"
SET "status" = 'VALIDATED',
    "approvalTier" = 'VALIDATED',
    "approved" = false
WHERE "slug" IS NOT NULL
  AND "reviewedById" IS NULL
  AND "approvedById" IS NULL;
