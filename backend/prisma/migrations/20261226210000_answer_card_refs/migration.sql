-- Story 12.7 (D25): what a stored Ask card was built from, and when. New columns only; no existing data is touched.
-- "builtAt" stays NULL on cards stored before this, which marks them for a rebuild on their next request.
ALTER TABLE "answer_cards" ADD COLUMN "entityRefs" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "answer_cards" ADD COLUMN "builtAt" TIMESTAMP(3);
