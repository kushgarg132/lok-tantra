-- Story 9.5: register the pilot State roster pages (idempotent; keeps lastFetchedAt and fetchCount).
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "attributionText", "permissionStatus", "fallback")
VALUES
  ('src_state_rosters_in_tn', 'state-rosters-in-tn', 'https://www.tn.gov.in/minister_list.php', 'Government of Tamil Nadu', NULL,
   'Council of Ministers, Government of Tamil Nadu.', 'unknown', 'Manual import of the saved page (state-rosters-in-tn takes html)'),
  ('src_state_rosters_in_sk', 'state-rosters-in-sk', 'https://www.sikkim.gov.in/mygovernment/whos-who/council-of-ministers', 'Government of Sikkim', NULL,
   'Council of Ministers, Government of Sikkim.', 'unknown', 'Manual import of the saved page (state-rosters-in-sk takes html)'),
  ('src_state_rosters_in_ml', 'state-rosters-in-ml', 'https://meghalaya.gov.in/key-contacts/council-of-ministers', 'Government of Meghalaya', NULL,
   'Council of Ministers, Government of Meghalaya.', 'unknown', 'Manual import of the saved page (state-rosters-in-ml takes html)')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "urlPattern" = EXCLUDED."urlPattern",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "fallback" = EXCLUDED."fallback";
