-- Story 9.4: Positions with many holders at once, and the document a Portfolio row came from.
ALTER TABLE "Position" ADD COLUMN "multiHolder" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Portfolio" ADD COLUMN "sourceUrl" TEXT;
-- The Council ranks are multi-holder now, before seed-offices.ts re-runs (it sets the rest from the catalogue).
UPDATE "Position" SET "multiHolder" = true
WHERE "catalogueKey" IN ('union.cabinet-minister', 'union.minister-of-state-ic', 'union.minister-of-state');

-- Story 9.4: register the Cabinet Secretariat list (idempotent; keeps lastFetchedAt and fetchCount).
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "attributionText", "permissionStatus", "fallback")
VALUES ('src_union_ministers', 'union-ministers', 'https://cabsec.gov.in/about-us/council-of-ministers', 'Cabinet Secretariat, Government of India', NULL,
        'List of Council of Ministers with portfolios, Cabinet Secretariat.', 'unknown', 'Manual import of the saved page (union-ministers takes html)')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "urlPattern" = EXCLUDED."urlPattern",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "fallback" = EXCLUDED."fallback";
