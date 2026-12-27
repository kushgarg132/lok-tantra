# Story 11.2: District to Constituency Mapping

Status: review

## Story

As Aman,
I want my District page to list its MLAs and MP,
so that I see all my representatives in one place.

Implements: CV-FR-7 (District page links); M12. Acceptance criteria: `epics.md`, Story 11.2.

## Spike S4: the Source (2026-12-27, time-boxed)

| Source | Finding |
|---|---|
| LGD, "Constituency Coverage Details" and "State Wise Parliament Constituency and Assembly Constituency along with coverage" | The right source: it uses the same District codes as 11.1. Every download and report needs a captcha, so it was not read from here |
| ECI, Delimitation Order 2008 (readable) | Lists each State's Assembly Constituencies under headings of its Districts, but those are the Districts of that time, by name and without codes. Many were split or renamed since. Good for checking, not for loading |
| data.gov.in (LGD datasets) | robots.txt disallows everything: not read |
| State CEO sites | Not opened. A search shows single PDFs per State in different forms |

**Decision: LGD, by manual import.** The owner downloads the constituency report of each State and brings it into two columns. No mapping data is in this story.

## Decisions

- **D-1 `DistrictConstituency` joins two Jurisdictions**, as `PinCodeConstituency` does, not the legacy `District` and `Constituency` rows.
- **D-2 Our own two-column CSV** (`constituency,district`), because the columns of LGD's report are unknown here. Format: `docs/etl-pipelines.md#district-constituencies`.
- **D-3 One change per constituency**: its list is replaced whole and can be undone.
- **D-4 One State per file.** All 4,666 constituencies in one run went over the 60-second limit of the apply transaction in a test.
- **D-5 The check** is `npm run report:districts`: it lists each current AC and PC without a current District.

## Not covered

- AC 2 is not met yet: with no file loaded, all 4,123 Assembly and 543 Lok Sabha constituencies are open exceptions. The one lasting exception is Sikkim's Sangha seat, which has no area.
- No page reads the mapping yet (Story 11.6).
