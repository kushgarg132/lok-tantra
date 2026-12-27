-- Story 11.1: a legacy District row points at its Jurisdiction (LGD-<code>), as StateUT and Constituency do. Additive; no row is
-- rewritten here: the lgd import links each District row by State and name (live had none on 2026-12-27).
ALTER TABLE "District" ADD COLUMN "jurisdictionId" TEXT;
CREATE UNIQUE INDEX "District_jurisdictionId_key" ON "District"("jurisdictionId");
ALTER TABLE "District" ADD CONSTRAINT "District_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Register the lgd source (idempotent; keeps lastFetchedAt and fetchCount).
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "licence", "attributionText", "permissionStatus", "fallback")
VALUES ('src_lgd', 'lgd', 'https://lgdirectory.gov.in/', 'Local Government Directory, Ministry of Panchayati Raj', NULL,
        'Free reproduction with acknowledgement (LGD copyright policy)',
        'Districts and their codes: Local Government Directory (LGD), Ministry of Panchayati Raj.', 'open',
        'Manual import only: downloads need a captcha')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "licence" = EXCLUDED."licence",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "fallback" = EXCLUDED."fallback";
