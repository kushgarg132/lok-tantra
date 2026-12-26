# Story 10.2: Assembly Constituencies and Seats

Status: review

## Story

As Neha,
I want my Assembly Constituency and its seat on record,
so that I can find my MLA.

Implements: CV-FR-1 (ACs); P7; M1. Acceptance criteria: `epics.md`, Story 10.2.

## Sources (spike S2, for this story only)

`www.eci.gov.in/robots.txt` allows automated access and its delimitation PDFs download. The site's pages are a JavaScript shell. ECI results and affidavits were not checked.

| States | Source |
|---|---|
| 29 States and UTs | Delimitation of Parliamentary and Assembly Constituencies Order, 2008 (ECI) |
| Assam | ECI Final Papers 1 to 7 of the 2023 delimitation. ECI's final order itself is a scan without text |
| Jammu & Kashmir | J&K Official Gazette, 5 May 2022, from the Internet Archive's copy: `ceojk.nic.in` did not answer |

- 4,123 seats: 614 SC, 556 ST, 12 Bhutia-Lepcha, 1 Sangha. The SC and ST totals of every State equal Schedule II of the 2008 order, or the later order.
- Every seat's number and name was also compared with Wikipedia's list for that State. No difference is left without a reason; the reasons are in `backend/scripts/build-assembly-constituencies.py`.
- Set by hand, each with its reason there: the reservation of 9 seats (six that the order's table leaves unmarked or prints on another line, Obra and Duddhi in Uttar Pradesh, ST since 2014, and the Sangha seat), and 42 names that the PDF text breaks or misprints. For Obra and Duddhi the source is press reports of the notification and the High Court ruling, not the notification.

## Decisions

- **D-1 One committed file**, built offline by the script; `npm run db:seed:assembly-seats` loads it in one transaction and checks both counts.
- **D-2 Official names.** The order's spelling is the name; the common or newer one (Prayagraj West, Koyilandy) is an alias, so search finds both.
- **D-3 Validity dates** are set for Assam (2023-08-11) and J&K (2022-05-05), the dates of their orders, not of their coming into force. The 2008 order prints no date for its schedules, so the others have none, as the Lok Sabha seats.
- **D-4 The 24 J&K seats under Pakistani occupation are not listed**: the 2022 order leaves them out of its table.
- **D-5 `/place/AC-…` shows the seat as "not available"** until results come (Story 10.7). `/me` gets its Assembly step in Story 10.11.
- **D-6 Name search** folds each name once and builds the spelling skeleton only when the first letters fit: with the new names a lookup went from 253 ms to 41 ms on average, with the same results for 118 test queries.

## Not covered

- State-layer Coverage falls from 24.8% to 1.8%: 4,123 seats without a holder now count.
- The Lok Sabha constituency of each seat is not recorded.
- Two seats of one State can share a name (Kalol in Gujarat, nos. 38 and 127); search shows them alike.
