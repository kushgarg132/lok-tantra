# Story 12.7: Fresh Answer Cards

Status: review

## Story

As Aman,
I want a shared card to reflect changes,
so that I never share a stale answer.

Implements: D25; M15. Acceptance criteria: `epics.md`, Story 12.7.

## Decisions

- **D-1 Staleness is decided on read.** `isStale` (`lib/answer/store.ts`) looks for an `EntityEvent` on one of the card's `entityRefs` since `builtAt`. No event writer needs a hook, and a missed hook cannot leave a card stale.
- **D-2 New terms.** A new Tenure or Vacancy has an id no card knows, so an event whose payload (`before` or `after`) names the Office in `positionId` counts too.
- **D-3 Two limits.** Events are stamped inside their transaction (up to 60 s), so the check looks back 2 minutes before `builtAt`. A structured card older than one day is always rebuilt: freshness flags, Source permission and seeds change without an event.
- **D-4 Refs include hidden rows.** `officeRefs` (`lib/data/office.ts`) returns ids of hidden Tenures and Persons too, so an Unhide refreshes the card. The refs stay in the table and are never in a response.
- **D-5 Rebuilt for its own date.** `GET /api/answers/:slug` rebuilds a stale card in place (same key, slug and `asOf`). When the record no longer answers it (hidden, gone, unsourced) the link answers 404 and never the old text; it works again after an Unhide.
- **D-6 RAG cards.** They come from content in the repo, so their refs are empty and only `builtAt IS NULL` (stored before this story, `offline:` keys included) makes them stale. A shared link rebuilds one with the template and no model call, because that GET has no Ask rate limit; an ask rebuilds it the normal way.
- **D-7 Page cache.** `/a/<slug>` and its share image now use `FACT_REVALIDATE` (360 s, was 3600 s) and are covered by `fact-revalidate.test.ts`.

## Dev Agent Record

- Checked on a restored copy of the live DB (2026-12-26): hide gives 404, Unhide and a new Tenure rebuild, an unchanged card is served as stored, and all 11 stored `offline:` cards were rebuilt.
- Migration `20261226210000_answer_card_refs`: two new columns on `answer_cards`, no data touched.
- Limit: chat apps keep their own copy of a link preview; we cannot refresh it.

## Review (2026-12-26)

Fixed with Story 12.3: a rebuilt card measured freshness on its own date, so an old shared card never showed "may be outdated". `getOfficeView` now takes the date asked about and the clock separately.
