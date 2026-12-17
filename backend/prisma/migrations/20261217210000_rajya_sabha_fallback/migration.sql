-- Story 8.13 review: the adapter takes no manual import. Text of the Source register only.
UPDATE "DataSource" SET "fallback" = 'None: the last stored members stay and are marked as possibly outdated' WHERE "name" = 'rajya-sabha';
