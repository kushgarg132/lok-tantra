# Story 12.9: CSV Export

Status: review

## Story

As Ravi,
I want to export a group table with sources,
so that I can work with it offline.

Implements: CV-FR-15 (export). Acceptance criteria: `epics.md`, Story 12.9.

## Decisions

- **D-1 One reader.** `GET /api/groups/:kind/:id.csv` writes the rows of `getGroup` (`lib/data/group-csv.ts`), so what the page hides the file hides. `sort` is the only parameter; the page's link carries the current one.
- **D-2 Same columns for every group**, empty where a group has no such value. "Status" tells "in office", "vacant since" and "not available" apart, and says when a record was not checked recently. Assets and attendance have their own source columns.
- **D-3 Formula cells** (`= + - @`, also after a space, tab or line break) get a `'` in front. Numbers are not touched.
- **D-4 `private, no-store`** and a plain link, so nothing fetches the file before a click.

## With it: which text answers a public question

"Union cabinet" got the Union Budget text: retrieval ranks by spelling and "Union" is in that title. `relevantChunks` (`lib/answer/relevance.ts`) now ranks the relevant texts by how rare the matched words are, title before keywords. A question of two words or more is searched a second time by its own words, without "the" and "of", and a text whose title holds them all is added. "Governor" no longer counts as the same word as "government". Cards are stored per day, so an old one is served until midnight UTC.

## Open

- "What is the cabinet?" still shows Article 163 (the Governor's council) first, and "What powers does the President have?" Article 143. Better texts need a better index, not another weight.
- A 500-character question takes about 2 s of fuzzy search (unchanged; Ask is rate limited).
