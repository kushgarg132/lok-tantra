-- Redesign phase 4a: register the commons-photos source (idempotent; keeps lastFetchedAt and fetchCount).
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "attributionText", "permissionStatus", "fallback")
VALUES
  ('src_commons_photos', 'commons-photos', 'https://commons.wikimedia.org/', 'Wikimedia Commons, through Wikidata', NULL,
   'Photos of office holders under an open licence. The author and licence of each are listed on the photo credits page.', 'open', 'Initials instead of a photo')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "urlPattern" = EXCLUDED."urlPattern",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "fallback" = EXCLUDED."fallback";
