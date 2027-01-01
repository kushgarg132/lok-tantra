-- Story 9.8: register the Supreme Court judges source (idempotent; keeps lastFetchedAt and fetchCount).
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "attributionText", "permissionStatus", "fallback")
VALUES
  ('src_judges_supreme_court', 'judges-supreme-court', 'https://www.sci.gov.in/chief-justice-judges/', 'Supreme Court of India', NULL,
   'Chief Justice and Judges, Supreme Court of India.', 'unknown', 'Manual import of the saved list page (judges-supreme-court takes html)')
ON CONFLICT ("name") DO NOTHING;
