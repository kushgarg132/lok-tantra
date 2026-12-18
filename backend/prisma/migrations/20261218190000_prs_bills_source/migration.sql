-- Story 5.8: register the PRS Bill Track Source (idempotent; keeps lastFetchedAt and fetchCount). CC BY 4.0 per the site footer.
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "licence", "attributionText", "permissionStatus", "fallback")
VALUES ('src_prs_bills', 'prs-bills', 'https://prsindia.org/billtrack', 'PRS Legislative Research', 'https://prsindia.org/billtrack/{id}',
        'CC BY 4.0', 'Bill data from PRS Legislative Research (prsindia.org), CC BY 4.0.', 'open', 'Bill pages on sansad.in, by hand')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "urlPattern" = EXCLUDED."urlPattern", "licence" = EXCLUDED."licence",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "fallback" = EXCLUDED."fallback";
