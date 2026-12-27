# Story 11.4: District Officers Engine and Pilot States

Status: review

## Story

As Aman,
I want District officers from official sites,
so that I know who runs my District.

Implements: CV-FR-7 (data). Acceptance criteria: `epics.md`, Story 11.4.

## What was built

- `district-officers-<in-xx>`: one engine, one adapter and one config entry per State, weekly, `expansion` (`docs/etl-pipelines.md#district-officers`).
- Pilot States Bihar, Karnataka and Tamil Nadu, each with a config for all its Districts and a fixture cut down from real pages of 2026-12-27.
- `sourceUpdatedAt` on the terms of Sources whose page prints a date.
- A typed JSON import per State.

## Checked

End to end on a throwaway Postgres with 15 synthetic District rows (five per pilot State, codes made up, names as the sites write them) against the real sites on 2026-12-27: first run held for review, approval, second run opened the terms, third run changed nothing and confirmed them. 42 of 45 Offices filled: Bihar 14, Karnataka 15, Tamil Nadu 13. Kanchipuram's home page gave no Collector.

## Decisions

- **D-1 Hosts are listed, not guessed.** District names and hosts come from the national directory (igod.gov.in) and a DNS check. Host names mislead: `bilaspur.nic.in` is in Chhattisgarh, `hamirpur.nic.in` in Uttar Pradesh.
- **D-2 Matched by name and alias inside the State.** The sites print no LGD code. No District and no code is created here.
- **D-3 The "Who's Who" list counts only while it names the card's Collector.** Many lists are years old.
- **D-4 New people do not carry a failed check** (`reviewNewPeople`), so a State's group can be approved after a spot-check. There can be about 2,000 of them.
- **D-5 `sourceUpdatedAt` is written when a run confirms a term** (`checkedScope` may now give the date), not in a proposal: the date moves every week and would fill the queue.
- **D-6 A run held for review now confirms the terms it did see.** Before, one new name in a State left every other term of that run unchecked. A run stopped by a guard still confirms only unchanged documents. This applies to all adapters: each `checkedScope` was read again and names only rows its document states, minus open proposals. A test covers the held and the guard-stopped run.
- **D-7 One data-only migration**, `20261227210000_district_officers_sources`: 36 `DataSource` rows, for this Story and 11.5.

## Not covered

- Live has no District rows until the LGD file is imported; until then these feeds do nothing.
- The other States are Story 11.5; the page and the audit gate are Stories 11.6 and 11.3.
- A head of police taken from a list can be older than the Collector next to it: the list proves only that it was edited since the Collector came.
