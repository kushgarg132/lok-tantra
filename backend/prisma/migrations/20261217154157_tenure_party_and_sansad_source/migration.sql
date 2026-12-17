-- AlterTable
ALTER TABLE "Tenure" ADD COLUMN     "partyName" TEXT,
ADD COLUMN     "termNo" INTEGER;


-- Story 8.11: register the Lok Sabha Source (idempotent; keeps lastFetchedAt and fetchCount). No licence is stated on the
-- API, so licence stays NULL and the permission unknown: pages show "licence not stated".
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "attributionText", "permissionStatus", "fallback")
VALUES ('src_sansad_ls', 'sansad-ls', 'https://sansad.in', 'Lok Sabha Secretariat', 'https://sansad.in/ls/members/biography/{id}',
        'Source: Lok Sabha, Parliament of India (sansad.in).', 'unknown', 'Election Commission of India results (manual entry)')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "urlPattern" = EXCLUDED."urlPattern",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "fallback" = EXCLUDED."fallback";
