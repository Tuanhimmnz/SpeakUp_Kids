ALTER TABLE "Exercise" ADD COLUMN "ageBands" TEXT[] NOT NULL DEFAULT ARRAY['4-6', '7-8']::TEXT[];

CREATE TABLE "PracticePlanRevision" (
    "id" UUID NOT NULL,
    "childId" UUID NOT NULL,
    "dataEpoch" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "actorId" UUID NOT NULL,
    "exerciseIds" UUID[] NOT NULL,
    "pinnedExerciseId" UUID,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PracticePlanRevision_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PracticePlanRevision_childId_fkey" FOREIGN KEY ("childId") REFERENCES "ChildProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PracticePlanRevision_childId_dataEpoch_revision_key" ON "PracticePlanRevision"("childId", "dataEpoch", "revision");
