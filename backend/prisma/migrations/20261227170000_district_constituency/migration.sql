-- Story 11.2: which Districts a Constituency lies in (many-to-many), with its Source. Additive: a new, empty table.
CREATE TABLE "DistrictConstituency" (
    "districtId" TEXT NOT NULL,
    "constituencyId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "lastCheckedAt" TIMESTAMP(3) NOT NULL,
    "sourceUrl" TEXT,

    CONSTRAINT "DistrictConstituency_pkey" PRIMARY KEY ("districtId","constituencyId")
);
CREATE INDEX "DistrictConstituency_constituencyId_idx" ON "DistrictConstituency"("constituencyId");
ALTER TABLE "DistrictConstituency" ADD CONSTRAINT "DistrictConstituency_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "Jurisdiction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DistrictConstituency" ADD CONSTRAINT "DistrictConstituency_constituencyId_fkey" FOREIGN KEY ("constituencyId") REFERENCES "Jurisdiction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DistrictConstituency" ADD CONSTRAINT "DistrictConstituency_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "DataSource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Register the district-constituencies source (idempotent; keeps lastFetchedAt and fetchCount).
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "licence", "attributionText", "permissionStatus", "fallback")
VALUES ('src_district_constituencies', 'district-constituencies', 'https://lgdirectory.gov.in/', 'Local Government Directory, Ministry of Panchayati Raj', NULL,
        'Free reproduction with acknowledgement (LGD copyright policy)',
        'Districts of each constituency: Local Government Directory (LGD), Ministry of Panchayati Raj, or the official document linked.', 'open',
        'Manual import only: downloads need a captcha')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "licence" = EXCLUDED."licence",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "fallback" = EXCLUDED."fallback";
