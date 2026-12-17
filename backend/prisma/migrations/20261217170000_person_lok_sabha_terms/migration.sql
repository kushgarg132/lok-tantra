-- AlterTable
ALTER TABLE "Person" ADD COLUMN     "lokSabhaTerms" INTEGER[] DEFAULT ARRAY[]::INTEGER[];


-- Story 8.12: register the Source of the House lists (idempotent). Same publisher and terms as sansad-ls.
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "attributionText", "permissionStatus", "fallback")
VALUES ('src_sansad_ls_history', 'sansad-ls-history', 'https://sansad.in', 'Lok Sabha Secretariat', 'https://sansad.in/ls/members/biography/{id}',
        'Source: Lok Sabha, Parliament of India (sansad.in).', 'unknown', 'Election Commission of India statistical reports (manual import)')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "urlPattern" = EXCLUDED."urlPattern",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "fallback" = EXCLUDED."fallback";
