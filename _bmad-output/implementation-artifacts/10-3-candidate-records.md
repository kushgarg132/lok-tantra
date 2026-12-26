# Story 10.3: Candidate Records

Status: review

## Story

As Neha,
I want each candidacy kept per election,
so that later elections never erase earlier ones.

Implements: CV-FR-10 (model, results); D12; C2. Acceptance criteria: `epics.md`, Story 10.3.

## Decisions

- **D-1 One row per Person, Election and constituency**, enforced by a unique key. A later election adds a row.
- **D-2 The constituency is a `Jurisdiction`** (a PC or an AC), not the empty legacy `Constituency` table.
- **D-3 `partyName` is text as the Source writes it**, like `Tenure.partyName`: results name parties that have no `PoliticalParty` row.
- **D-4 Votes, share and result can be empty** until they are declared. `result` is `won` or `lost`.
- **D-5 The migration moves old rows and stops rather than lose one.** Live had 0 rows on 2026-12-26, so nothing moved.

## Consumers

- `lib/data/profiles.ts` (the profile panel of the Power Explorer) and `lib/search/indexers/representatives.indexer.ts` read it through
  the relation `Person.elections`, so a search for the model's name misses them. The relation is now `Person.candidacies`.
- `lib/updater/apply/person.ts` refuses to delete a Person with candidacies.
- `lib/data/elections.ts` never read `ElectionCandidate`.
- New: `CandidateRecord` is a Fact entity. It can be hidden and reported, its reports count for the Person's party, and both readers
  leave out hidden rows, rows in a hidden constituency and, on the profile, rows without a declared result.

## Not covered

- Nothing fills the table yet: results come with 10.7 to 10.9, the Person and place pages with 10.11.
