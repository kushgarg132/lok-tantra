-- Story 10.10: the Source register row of the affidavits import. Additive: no table or other row changes.
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "attributionText", "permissionStatus", "fallback")
VALUES
  ('src_affidavits', 'affidavits', 'https://affidavit.eci.gov.in', 'Election Commission of India', NULL,
   'Declared by the candidate in the affidavit filed with the nomination (Form 26), as published by the Election Commission of India.', 'unknown',
   'Typed JSON by manual import: the portal gives each affidavit as a file, not as structured fields')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "urlPattern" = EXCLUDED."urlPattern",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "fallback" = EXCLUDED."fallback";
