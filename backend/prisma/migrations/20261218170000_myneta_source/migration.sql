-- Story 5.6: register the MyNeta Source, locked. ADR has not granted permission for bulk use (CV-NFR-13), so the
-- `myneta` adapter refuses to run until "permissionStatus" is 'granted'. Idempotent; keeps lastFetchedAt and fetchCount,
-- and never takes back a permission already recorded as granted. No licence until ADR states its terms.
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "attributionText", "permissionStatus", "fallback")
VALUES ('src_myneta', 'myneta', 'https://myneta.info', 'Association for Democratic Reforms (ADR) / MyNeta', 'https://myneta.info/{election}/candidate.php?candidate_id={id}',
        'Source: ADR / MyNeta (myneta.info), from candidates'' affidavits.', 'pending', 'ECI affidavits (Story 10.10)')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "urlPattern" = EXCLUDED."urlPattern",
  "attributionText" = EXCLUDED."attributionText", "fallback" = EXCLUDED."fallback",
  "permissionStatus" = CASE WHEN "DataSource"."permissionStatus" = 'granted' THEN 'granted' ELSE EXCLUDED."permissionStatus" END;
