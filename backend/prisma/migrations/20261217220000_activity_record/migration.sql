-- CreateEnum
CREATE TYPE "ActivityKind" AS ENUM ('ATTENDANCE_PCT', 'QUESTIONS', 'DEBATES', 'PRIVATE_MEMBER_BILLS');

-- CreateTable
CREATE TABLE "ActivityRecord" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "legislature" TEXT NOT NULL,
    "session" TEXT NOT NULL,
    "periodFrom" TIMESTAMP(3),
    "periodTo" TIMESTAMP(3),
    "kind" "ActivityKind" NOT NULL,
    "value" DECIMAL(7,2),
    "note" TEXT,
    "sourceId" TEXT,
    "sourceUpdatedAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActivityRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ActivityRecord_personId_legislature_session_kind_key" ON "ActivityRecord"("personId", "legislature", "session", "kind");

-- AddForeignKey
ALTER TABLE "ActivityRecord" ADD CONSTRAINT "ActivityRecord_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityRecord" ADD CONSTRAINT "ActivityRecord_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "DataSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Story 8.16: register the PRS MP Track Source (idempotent; keeps lastFetchedAt and fetchCount). CC BY 4.0 per the site footer.
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "licence", "attributionText", "permissionStatus", "fallback")
VALUES ('src_prs_mptrack', 'activity', 'https://prsindia.org/mptrack', 'PRS Legislative Research', 'https://prsindia.org/mptrack/18th-lok-sabha',
        'CC BY 4.0', 'Data from PRS Legislative Research (prsindia.org), CC BY 4.0.', 'open', 'Manual import of the MP Track CSV')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "urlPattern" = EXCLUDED."urlPattern", "licence" = EXCLUDED."licence",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "fallback" = EXCLUDED."fallback";
