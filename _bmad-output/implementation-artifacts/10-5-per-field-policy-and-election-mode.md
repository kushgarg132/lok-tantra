# Story 10.5: Per-Field Policy and Election Mode

Status: review

## Story

As Kush,
I want results weeks handled by rules,
so that I review only what needs a human.

Implements: CV-FR-21 (policy); D20, D35, P5. Acceptance criteria: `epics.md`, Story 10.5.

## Decisions

- **D-1 A field that is not in `POLICY` is `auto`.** That is how every feed worked before; the table lists what differs.
- **D-2 "First import" is the first stored value of the field for that candidacy.** Later changes apply on their own (CV-FR-21), except a declared
  case that is not stored yet: that row is a first import too. The declared case count is `review` as well, because "0 cases" is a statement.
- **D-3 The proposal waits on the held run's card, without a failed check.** Proposals with a failed check are never bulk-approved, and 10.10
  needs a sample review and then bulk approval. The run's other clean proposals apply.
- **D-4 Election mode is opt-in per adapter (`electionOf`).** 19 assembly elections are `declared` on the live site for good. Turning the guard off
  for every feed of those States would remove its protection. Only a results Source names its Election (first one: 10.7).
- **D-5 Only Tenures count against the seats**, each of opened, closed and changed. A seat has many candidates, so candidate rows are not turnover.
- **D-6 Counted per Election**, so a small State cannot hide behind a large one in the same run.
- **D-7 A document that had items and now has none still fails the run**, in election mode too (10.7, AC 4: an outage applies nothing).

## Not covered

- No results feed exists yet, so election mode is tested on fixtures only.
- MyNeta stays locked, so no affidavit has gone through the policy on live.
- The sample is still 10 per group; 30 per election is 10.10.
