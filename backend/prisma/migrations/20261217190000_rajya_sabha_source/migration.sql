-- Story 8.13: register the Rajya Sabha Source (idempotent; keeps lastFetchedAt and fetchCount). No licence is stated on the
-- API, so licence stays NULL and the permission unknown: pages show "licence not stated".
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "attributionText", "permissionStatus", "fallback")
VALUES ('src_rajya_sabha', 'rajya-sabha', 'https://sansad.in', 'Rajya Sabha Secretariat', 'https://sansad.in/rs/members/biography/{id}',
        'Source: Rajya Sabha, Parliament of India (sansad.in).', 'unknown', 'Seeded roster through manual import')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "urlPattern" = EXCLUDED."urlPattern",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "fallback" = EXCLUDED."fallback";
