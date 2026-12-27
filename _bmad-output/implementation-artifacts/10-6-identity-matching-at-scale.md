# Story 10.6: Identity Matching at Scale

Status: review

## Story

As Kush,
I want one Person per human across all Sources before bulk imports,
so that pages never split or merge people wrongly.

Implements: CV-FR-12; D15 (matching). Acceptance criteria: `epics.md`, Story 10.6.

## Decisions

- **D-1 Postgres scores, `match.ts` decides.** `similar.ts` asks `pg_trgm` once per run for every hint and hands the scores to the same functions with the same
  thresholds. On a copy of the live data: 2,631 names and aliases give the same normalised name in SQL and JS, and all 1,875 look-alikes were found again.
- **D-2 The indexes are on `name_key(name)`, not on the raw name.** `name_key()` is the SQL twin of `normalizeName()`; an index on the raw name could not serve a
  search that ignores honorifics and accents. Both `PersonAlias` and `Person` have one.
- **D-3 An alias never matches on its own.** A name equal to a stored alias, or the same words in another order, is a possible duplicate for a human.
- **D-4 Only an admin merges.** No run does (uncertain matches never auto-merge). The person's id, not a guess, picks the two; both show side by side first.
- **D-5 A merge is refused** when one Source lists both under two ids, when both stood in one seat in one election, or when a term both have carries
  portfolios or a hide on the record to be dropped (keep that record instead).
- **D-6 A hide follows the person.** Suppressions of the dropped record move to the kept one.
- **D-7 Undo restores the rows, not a copy of them.** `MergeLog.payload` holds the dropped row, the ids that moved and the rows both had. Later merges are undone
  first. What was written to the kept person since stays there.
- **D-8 A `create` proposal stays with the dropped id,** so undoing it later cannot delete the kept person.
- **D-9 "Same ExternalId on two Persons" is always zero:** `ExternalId` is unique on system and value. The rate counts names with one birth year; pairs with a missing
  birth date are listed apart and not counted.
- **D-10 Matching keys** are name, birth date, State and Constituency. A relative's name has no field in `PersonHint`. Declared age and party are allowed by AC 3 but
  no Source sends them yet; 10.8 adds the age if the namesakes need it.

## Not covered

- The page address of a dropped record stops working until the undo; there is no redirect.
- The dropped person's node stays in the Neo4j graph without edges, as after any person delete.
- Changing the normalisation needs a migration that replaces `name_key()` and rebuilds both indexes.
