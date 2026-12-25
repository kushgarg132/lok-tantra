# Story 12.2: Ask Router and the Office-Holder Intent

Status: review

## Story

As Aman,
I want "Who is the CM of Bihar?" answered from the record,
so that the answer is checkable.

Implements: CV-FR-13; D23, D24, P10; M13, M15. Acceptance criteria: `epics.md`, Story 12.2.

## Decisions

- **D-1 Office lookup by word set.** `findOfficeByName` (`lib/data/office.ts`) reduces the phrase and every Office title to the same set of words (filler dropped, short forms such as CM, PM, LG, DGP, RBI and State codes expanded, `JurisdictionAlias` names replaced) and needs an exact, unique match. "First Prime Minister of India", "PM of Nepal" and a bare "chief minister" match nothing.
- **D-2 Single-holder Offices only.** Judges, ministers and other multi-holder Offices belong to group answers (12.8); seats belong to "my representatives" (12.3). A portfolio ("finance minister") is not an Office here and keeps the RAG path.
- **D-3 Rebuilt on every ask.** Structured cards are stored under `fact:<hash>` with a `fact-` slug for sharing, but an ask never serves the stored text: it re-reads the record and replaces the stored card. The stored card only saves a repeat LLM routing call. A shared `/a/<slug>` page shows the last build until Story 12.7 marks cards stale.
- **D-4 Sourced or nothing.** A holder or Vacancy without a Source is not stated: Ask answers "No sourced answer found" and links the Office page. Gap rows come with 12.6.
- **D-5 Flag.** While `COVERAGE_PUBLIC` is off, only an ADMIN session takes the structured path, and `GET /api/answers/:slug` answers 404 to others for a holder card (`canSeeCoverage`, `lib/auth/guard.ts`). The `/a/<slug>` page reads without a session, so an admin's shared link also 404s until then.
- **D-6 Checker.** Structured text is all template from the row, no generated text, so the 12.4 checker does not run on it. The neutrality scan does.
- **D-7 LLM routing** runs only for callers on the structured path, with a key, inside the 12.5 cap, with a 4 s limit. The model returns an intent and an Office phrase, which goes through D-1. Bad output, a failure or an unknown Office falls through to RAG. Production has no `ANTHROPIC_API_KEY`, so it routes by pattern only today.

## Dev Agent Record

- Checked on a restored copy of the live DB (2026-12-25): all 276 single-holder Offices resolve from their own title, none ambiguous, lookup about 28 ms.
- Tests: `routes/__tests__/ask-office-holder.test.ts`, `suppression.contract.test.ts` (reader and Ask), `holder-card.test.tsx` (new block, vacancy, old cards).
