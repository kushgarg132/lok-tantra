-- AlterTable
ALTER TABLE "DataSource" ADD COLUMN     "attributionText" TEXT,
ADD COLUMN     "fallback" TEXT,
ADD COLUMN     "licence" TEXT,
ADD COLUMN     "permissionStatus" TEXT NOT NULL DEFAULT 'unknown',
ADD COLUMN     "publisher" TEXT,
ADD COLUMN     "urlPattern" TEXT;

-- AlterTable
ALTER TABLE "Person" ADD COLUMN     "fieldProvenance" JSONB;

-- AlterTable
ALTER TABLE "Tenure" ADD COLUMN     "lastCheckedAt" TIMESTAMP(3),
ADD COLUMN     "sourceId" TEXT,
ADD COLUMN     "sourceUpdatedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PersonAlias" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lang" TEXT NOT NULL,
    "script" TEXT NOT NULL,
    "sourceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonAlias_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PersonAlias_personId_idx" ON "PersonAlias"("personId");

-- CreateIndex
CREATE INDEX "PersonAlias_name_idx" ON "PersonAlias"("name");

-- CreateIndex
CREATE UNIQUE INDEX "PersonAlias_personId_name_lang_key" ON "PersonAlias"("personId", "name", "lang");

-- CreateIndex
CREATE INDEX "Tenure_sourceId_idx" ON "Tenure"("sourceId");

-- AddForeignKey
ALTER TABLE "Tenure" ADD CONSTRAINT "Tenure_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "DataSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonAlias" ADD CONSTRAINT "PersonAlias_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonAlias" ADD CONSTRAINT "PersonAlias_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "DataSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Story 8.4: register the Wikidata Source (idempotent; keeps lastFetchedAt and fetchCount).
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "licence", "attributionText", "permissionStatus", "fallback")
VALUES ('src_wikidata_offices', 'wikidata-offices', 'https://www.wikidata.org', 'Wikidata', 'https://www.wikidata.org/wiki/{id}',
        'CC0 1.0 Universal', 'Data from Wikidata (CC0).', 'open', 'Official gazette or Parliament site (manual entry)')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "urlPattern" = EXCLUDED."urlPattern", "licence" = EXCLUDED."licence",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "fallback" = EXCLUDED."fallback";

-- Story 8.4 (AC 4): Wikidata-managed Tenures (those with a wikidata-stmt ExternalId) get the Source and their last
-- successful check. sourceUpdatedAt stays NULL: Wikidata statements carry no change date the feed reads.
UPDATE "Tenure" t SET
  "sourceId" = (SELECT "id" FROM "DataSource" WHERE "name" = 'wikidata-offices'),
  "lastCheckedAt" = COALESCE(
    (SELECT MAX("finishedAt") FROM "UpdateRun" WHERE "source" = 'wikidata-offices' AND "status" = 'applied'),
    t."startDate")
FROM "ExternalId" e
WHERE e."entityType" = 'tenure' AND e."entityId" = t."id" AND e."system" = 'wikidata-stmt';
