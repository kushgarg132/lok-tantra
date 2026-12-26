# Story 12.6: Disambiguation, Gaps and Declines

Status: review

## Story

As Aman,
I want Ask to say when it is unsure or has no data,
so that I am never misled.

Implements: CV-FR-14; D24; M15. Acceptance criteria: `epics.md`, Story 12.6.

## Decisions

- **D-1 Choices.** `findOffice` returns the exact Office, else every Office whose title holds all the words asked ("Chief Minister" gives 31), without deputies unless asked for. A choice carries a full question ("Who is the Chief Minister of Bihar?") that resolves by itself. People can share a name, so their choices also carry `pick`, an id that must be among the matches of the question.
- **D-2 Declines run first.** `declineOf` (`lib/answer/classify.ts`) is pattern-based, English only, and runs before the cache and any model call. It is tuned for precision: a missed opinion question still meets the neutrality scan.
- **D-3 "Is X corrupt?"** (`intents/declared-cases.ts`) shows the declared count, affidavit year and link, or "not available". Every word asked must be a word of the name: the search's spelling guesses would put a stranger next to an accusation. Nothing is stored or shareable. While `COVERAGE_PUBLIC` is off, only an ADMIN gets the lookup; others get the decline.
- **D-4 Gap.** One row per `no_sourced_answer`, with intent, slots, Office title and Layer. When no Office is known the Layer comes from the question's words (`layerOf`). No user or IP. The daily coverage-snapshot job sets `question` to null after 90 days; the counts stay. A block by the neutrality scan is not a Gap (it is audited).
- **D-5 Relevance gate.** Retrieval always returned its nearest text, so few questions were ever "unanswered" ("Who is current pm" gave Article 22). A chunk now needs half of the question's own words, one of them in its title or keywords (`relevance.ts`). Ask only; the assistant and search are unchanged. It also applies when a card from before 12.7 is rebuilt, so a shared link to such an answer gives 404.

## Open

- The wording under declared cases (`ask.cases.note`) and the new sentence in the Privacy notice (`legal.privacy.visitors.p5`) are drafts until the owner's sign-off (13.10).
- No Person has declared cases stored yet (MyNeta is locked, Epic 10), so the template says "not available" for everyone today.
- Database backups keep a question's text until the backup expires.

## Dev Agent Record

- Checked on a restored copy of the live DB (2026-12-26): all 31 "chief minister" choices resolve, Gap rows, the purge and the admin report work, no schema drift.
- Migration `20261226220000_gap`: new table only.

## Review (2026-12-26)

An independent review found no leak. Fixed with Story 12.3: accusation wordings that were missed ("criminal cases against X", "has X been convicted"), civics questions declined by mistake ("Will an ordinance become law?"), curly apostrophes lost in `sanitizeQuery`, "vote" not matching "voter" in the relevance gate, a bare place or "chief" offering a long list of Offices, Offices of a hidden Institution among the choices, and old cards rebuilt for a question Ask now declines. The wordings are regression tests in `classify.test.ts`.

Known: a 500-character question costs about 2 s of retrieval CPU (older than this story, limited to 8 asks a minute per IP).
