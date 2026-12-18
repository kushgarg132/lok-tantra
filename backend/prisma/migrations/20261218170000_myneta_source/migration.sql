-- Story 5.6: register the MyNeta Source, locked. ADR has not granted permission for bulk use (CV-NFR-13), so the
-- `myneta` adapter refuses to run until "permissionStatus" is 'granted' (set by hand once ADR agrees). DO NOTHING on an
-- existing row: never overwrite a recorded status, URL or attribution. No licence until ADR states its terms.
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "attributionText", "permissionStatus", "fallback")
VALUES ('src_myneta', 'myneta', 'https://myneta.info', 'Association for Democratic Reforms (ADR) / MyNeta', 'https://myneta.info/{election}/candidate.php?candidate_id={id}',
        'Source: ADR / MyNeta (myneta.info), from candidates'' affidavits.', 'pending', 'ECI affidavits (Story 10.10)')
ON CONFLICT ("name") DO NOTHING;
