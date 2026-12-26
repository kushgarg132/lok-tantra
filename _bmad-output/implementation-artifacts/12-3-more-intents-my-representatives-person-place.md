# Story 12.3: More Intents: My Representatives, Person, Place

Status: review

## Story

As Neha,
I want "Who is my MLA?" and "Tell me about {Person}" answered,
so that Ask covers the common questions.

Implements: CV-FR-13. Acceptance criteria: `epics.md`, Story 12.3.

## Decisions

- **D-1 My representatives** (`intents/my-reps.ts`). Ask never guesses where someone lives: without a place it offers the States, then that State's constituencies. The answer is the Office card of the seat. Two constituencies of one name are offered with their States. "Who is my MLA?" is an honest Gap with a link to the MP finder: Assembly seats come with Epic 10.
- **D-2 Person** (`intents/person.ts`). Only a full name that one Person has is answered at once. A partial or shared name is confirmed first, and every word asked must be a word of the name (`intents/people.ts`, shared with declared cases): the search's spelling guesses never pick a Person. Up to 6 sourced Offices, current ones first; terms without a Source are left out. On a past date only what was so then is shown.
- **D-3 Place** (`intents/place.ts`). An exact State or constituency name, or a State code. A State lists the holders of its main Offices (`leadership`, Story 9.12); ministers and Offices without a sourced holder are counted in the link to the full page, never called vacant.
- **D-4 One new block, `record`**: dated, linked rows for a Person or a place. The Sources are on the card (`card.sources`). It is a Fact card, so it stays behind `COVERAGE_PUBLIC` like `holder`.
- **D-5 Freshness.** The refs of a Person card are the Person, their terms and Offices; `isStale` now also reads `personId` in an event's payload, so a new term refreshes the card.
- **D-6** `pick` is part of the card's key: two namesakes have two cards. The classifier's slot is now `phrase` for every intent.
