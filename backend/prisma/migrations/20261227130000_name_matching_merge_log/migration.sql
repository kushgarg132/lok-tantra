-- Story 10.6 (CV-FR-12, D15): name matching in Postgres, and the log that makes a merge of two people undoable.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- The SQL twin of normalizeName() in lib/updater/match.ts: lower case, no Latin accents, punctuation or honorifics; letters and
-- vowel signs of every script are kept. The integration test compares both. Changing it needs a new migration that rebuilds the indexes.
CREATE FUNCTION name_key(text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT btrim(regexp_replace(regexp_replace(
    ' ' || regexp_replace(lower(regexp_replace(normalize($1, NFKD), '[\u0300-\u036f]', '', 'g')), '[\u0001-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u00bf\u2000-\u206f\u0964\u0965]+', ' ', 'g') || ' ',
    ' (shri|sri|smt|shrimati|sushri|kumari|km|dr|prof|adv|mr|mrs|ms|late)(?= )', ' ', 'g'), ' +', ' ', 'g'))
$$;

CREATE INDEX "Person_name_key_idx" ON "Person" USING GIN (name_key("name") gin_trgm_ops);
CREATE INDEX "PersonAlias_name_key_idx" ON "PersonAlias" USING GIN (name_key("name") gin_trgm_ops);

-- CreateTable
CREATE TABLE "MergeLog" (
    "id" TEXT NOT NULL,
    "keptId" TEXT NOT NULL,
    "droppedId" TEXT NOT NULL,
    "keptName" TEXT NOT NULL,
    "droppedName" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "mergedBy" TEXT NOT NULL,
    "mergedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneBy" TEXT,
    "undoneAt" TIMESTAMP(3),

    CONSTRAINT "MergeLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MergeLog_mergedAt_idx" ON "MergeLog"("mergedAt");
