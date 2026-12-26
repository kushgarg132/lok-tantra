# Story 13.2: Monthly Accuracy Audit

Status: review

## Story

As Kush,
I want a monthly independent check,
so that accuracy is measured, not assumed.

Implements: CV-NFR-2; V4. Acceptance criteria: `epics.md`, Story 13.2.

## Decisions

- **D-1 No second schedule.** The daily `coverage-snapshot` job (03:30 IST) calls `drawAuditSamples` last. It draws on its first run of a month, Indian time, and does nothing after that. A worker that is down on the 1st catches up the next day; a monthly cron would lose the month.
- **D-2 One draw per Layer and month.** The draw takes a Postgres advisory lock, then skips every Layer that already has a sample for the month. A retry, a restart or two jobs at once add nothing. A Layer that had no holder on the 1st is drawn on the first day it has one.
- **D-3 Who can be drawn.** The holders an Office page names today with a Source and a check date (the rules of `getOfficeView`), every holder of a multi-holder Office included. Hidden Facts and expired District checks are left out. A holder without a Source is left out, as in Coverage.
- **D-4 The claim is stored.** Name, Office, start date and Source URL as shown at the draw, with plain ids and no foreign keys, so a later correction does not change what is audited.
- **D-5 Hidden later.** When the Person, term, Office, Institution or place is hidden, or the Person or Office is deleted, the API sends no part of the claim, second Source or note. Such a sample can only be marked "could not verify"; a verdict given earlier stays in the counts. The audit log never holds the link or note.
- **D-6 A result needs a finished month.** `/coverage` shows a Layer's latest month in which every sample has a verdict, so a half-checked month never shows a figure. "Could not verify" is reported and left out of the share and the interval.
- **D-7 Tier A.** A Layer's sample mixes Tiers, and the 98% target is for Tier A only, so each card also gives its Tier A count beside the target. No pass or fail label: 30 holders cannot settle 98%.
- **D-8 Rounding.** The share and the lower end round down, the upper end rounds up. The interval has no correction for a Layer where all holders were checked, so it is wider than needed there.
- **D-9 For Story 11.3.** `AuditSample.jurisdictionId` is the State of a District Audit Gate draw; null is the monthly draw. The monthly job and `/coverage` read only null rows.

## Dev Agent Record

- Checked on a restored copy of the live DB (2026-12-26): the migration applies and `prisma migrate diff` shows no drift; two draws at once and a third gave one sample of 30 each for Union, Parliament and State, and none for District and Local body, which have no holders; a hidden holder's name left the list and was not drawn for the next month.
- Checked in Chromium on that copy at 390, 768 and 1280 px, light and dark: no serious axe finding; a verdict was recorded with the keyboard only.
- Migration `20261226230000_audit_sample`: a new table and enum, no data touched.
- Known, not from this story: for a signed-in user the site header is 46 px too wide at 768 px on every page.
