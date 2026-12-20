-- Story 9.7: register the union-bodies source (idempotent; keeps lastFetchedAt and fetchCount).
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "attributionText", "permissionStatus", "fallback")
VALUES
  ('src_union_bodies', 'union-bodies', 'https://cag.gov.in/en/page-cag-of-india', 'Comptroller and Auditor General of India; Cabinet Secretariat; Central Information Commission', NULL,
   'Heads of constitutional and statutory bodies, from each body''s official website.', 'unknown', 'Hand entry (hand-entry adapter) citing the body''s page')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "urlPattern" = EXCLUDED."urlPattern",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "fallback" = EXCLUDED."fallback";
