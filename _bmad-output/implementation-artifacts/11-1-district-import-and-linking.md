# Story 11.1: District Import and Linking

Status: review

## Story

As Aman,
I want every District on record with its official code,
so that I can find mine.

Implements: CV-FR-1 (Districts); D34 `lgd`; P7; M1, M12. Acceptance criteria: `epics.md`, Story 11.1.

## The Source

`lgdirectory.gov.in` answers and has no robots.txt, and its copyright policy allows free reproduction with acknowledgement. But every download and
report asks for a captcha, so no District file was read from here, and none was taken from a mirror. The State codes (36) come from the State list on its open pages.
**The column names are matched from their usual form and are unchecked against a real file.**

## Decisions

- **D-1 The owner uploads the file** ("All Districts of India", saved as CSV). Steps: `docs/etl-pipelines.md#lgd`. The import date is `Source.lastFetchedAt`.
- **D-2 A State's first list applies at once, without dates.** Later openings, closings and moves wait for review, because LGD's file has no dates: the
  proposal carries the day of the import and the reviewer sets the day of the order.
- **D-3 A code that is gone closes its District**, only in States the file covers. A file that leaves out over a fifth is refused.
- **D-4 Aliases**: the name before a rename, and 18 well-known official renamings (`RENAMED` in the adapter), whichever of the names LGD prints.
- **D-5 Three Offices per District** are made with it, and their number is asserted in the same transaction; `npm run report:districts` asserts the total.
- **D-6 Districts and their Offices are private** until 11.3 and 11.6 (`lib/data/district-gate.ts`). The graph sync and seed skip District terms.
- **D-7 The creation of a District cannot be undone**, because no Jurisdiction is ever deleted (Story 8.3). A corrected file closes a wrong one. A rename or a close can be undone.

## Backfill

On live (2026-12-27): 0 `District` rows and 19,308 PIN codes, none with a `districtId`. So there is nothing to link and no unmatched row to list.
The import links a `District` row by State and name when there is one, and its PIN codes with it.

## Not covered

- No District is on record until the owner uploads the file.
- `PinCode.districtId` stays empty: the District file has no PIN codes.
- Names in the local language are ignored: the file does not say which language they are in.
- The graph still syncs Tier B terms of the Union and the States, as before (D16 says Tier A only).
- Coverage gains a District Layer at 0% after the first import.
