# Story 11.3: District Audit Gate

Status: review

## Story

As Kush,
I want a State's District entries shown only after a sample check,
so that wrong names do not go public.

Implements: CV-FR-7 (audit gate); V4. Acceptance criteria: `epics.md`, Story 11.3.

## Decisions

- **D-1 No migration.** `AuditSample` came with Story 13.2 and has every column AC 1 names, and `jurisdictionId` was made for this story. One draw is the rows of one State with one `drawnAt`.
- **D-2 The gate is computed when read**, from the verdicts (`lib/data/district-gate.ts`). Nothing is stored, so correcting a verdict opens or closes a State at once.
- **D-3 The newest sample with every verdict in decides.** A new draw changes nothing until it is checked, and only one sample of a State can be open.
- **D-4 "Could not verify" counts as not correct.** The share is correct ÷ drawn, and so is the interval. Leaving it out, as the monthly audit does, would let one correct answer and 29 unverifiable ones open a State. 27 of 30 passes, 26 does not.
- **D-5 Before the gate opens** a District Office page shows "not available": no holder, no past holder and no Vacancy. A Person page leaves the District term out. Someone known only by such terms has no page and is in no list or search.
- **D-6 Old readers leave District terms out altogether**: the graph profile and the current Office of `/api/representatives`. They have no gate, no beta label and no 180-day rule.
- **D-7 The monthly audit** draws District holders of open States only: the others are shown to nobody.
- **D-8 Same screen**, `/admin/audit-samples`: the gate per State on top, and the same verdict form for its samples. Without a State the list now holds the monthly draws only.

## Not covered

- Officers loaded after a pass are public without a check, because AC 3 opens the State as a whole. The screen says so; draw again after a large load.
- Coverage counts District holders of closed States too. It is a count and names nobody.
- An Ask card stored while a State was open can name its officer for up to a day after the State closes (`store.ts`).
- No District holder is on record, so the gate was checked on synthetic rows only.
