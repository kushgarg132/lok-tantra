# prs-bills fixtures (Story 5.8)

Fetched 2026-12-18 with a generic User-Agent, honouring PRS's robots.txt (`Crawl-delay: 10`). PRS Legislative Research, CC BY 4.0.

- `billtrack.html`: https://prsindia.org/billtrack, 20 of its 980 rows (one per status and year group), markup unchanged.
- `the-tribunals-reforms-bill-2026.html`: https://prsindia.org/billtrack/the-tribunals-reforms-bill-2026, the bill article only.

The status cases in `prs-bills.test.ts` are edits of the real bill page made in the test (not saved files): the Rajya Sabha
"Passed" step removed (passed by Lok Sabha only), the description removed, the Introduced step removed.

sansad.in's bill list (https://sansad.in/ls/legislation/bills) was fetched once: its server HTML holds only labels (the
bills load in the browser from an undocumented API), so there is no sansad.in fixture.
