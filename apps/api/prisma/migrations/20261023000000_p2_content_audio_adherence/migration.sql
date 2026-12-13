-- AlterTable
ALTER TABLE "Exercise"
ADD COLUMN "status" TEXT NOT NULL DEFAULT 'DRAFT',
ADD COLUMN "mediaLicense" TEXT,
ADD COLUMN "mediaSource" TEXT,
ADD COLUMN "mediaMimeType" TEXT,
ADD COLUMN "approvedById" UUID,
ADD COLUMN "approvedAt" TIMESTAMP(3),
ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "Exercise"
SET "status" = CASE
  WHEN "approved" = true AND "enabled" = true THEN 'APPROVED'
  WHEN "enabled" = false THEN 'DISABLED'
  ELSE 'DRAFT'
END,
"mediaLicense" = CASE WHEN "promptImage" = '/cat.svg' THEN 'CC0-1.0 / Self-created project SVG' ELSE "mediaLicense" END,
"mediaSource" = CASE WHEN "promptImage" = '/cat.svg' THEN 'apps/web/public/cat.svg' ELSE "mediaSource" END,
"mediaMimeType" = CASE WHEN "promptImage" = '/cat.svg' THEN 'image/svg+xml' ELSE "mediaMimeType" END;

-- AlterTable
ALTER TABLE "PracticePlanRevision"
ADD COLUMN "targetSessionsPerWeek" INTEGER;

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "childId" UUID NOT NULL,
    "attemptId" UUID NOT NULL,
    "dataEpoch" INTEGER NOT NULL,
    "action" TEXT NOT NULL DEFAULT 'ATTEMPT_AUDIO_PLAYBACK',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuditEvent_attemptId_createdAt_idx" ON "AuditEvent"("attemptId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditEvent_childId_dataEpoch_idx" ON "AuditEvent"("childId", "dataEpoch");

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_childId_fkey" FOREIGN KEY ("childId") REFERENCES "ChildProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "PracticeAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
