-- Story 9.2: the document behind a Tenure or Vacancy (the Source register keeps only the Source's base URL).
ALTER TABLE "Tenure" ADD COLUMN "sourceUrl" TEXT;
ALTER TABLE "Vacancy" ADD COLUMN "sourceUrl" TEXT;

-- Story 9.2: register the hand-entry Source (idempotent; keeps lastFetchedAt and fetchCount). Every row it writes links its
-- own official document (sourceUrl), so the register's url is the page that explains hand entry.
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "attributionText", "permissionStatus", "fallback")
VALUES ('src_hand_entry', 'hand-entry', 'https://github.com/kushgarg132/lok-tantra/blob/main/docs/etl-pipelines.md#hand-entry', 'LokTantra (entered by hand)', NULL,
        'Entered by hand from the linked official document.', 'unknown', 'None: this is the fallback for offices no feed covers')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "urlPattern" = EXCLUDED."urlPattern",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "fallback" = EXCLUDED."fallback";
