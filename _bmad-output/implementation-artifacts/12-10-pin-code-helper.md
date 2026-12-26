# Story 12.10: PIN Code Helper

Status: review

## Story

As Neha,
I want to type my PIN code,
so that I find my constituencies faster.

Implements: CV-FR-3 (PIN); UX-DR32 (PIN helper); M14. Acceptance criteria: `epics.md`, Story 12.10.

## Spike S3: the Source

No open PIN-to-constituency table was found, so the pairs are worked out by area from public maps:

| Part | Source | Licence |
|---|---|---|
| 19,312 PIN areas | "All India Pincode Boundary", Department of Posts, data.gov.in (file from the `postal` release of github.com/ramSeraph/indian_admin_boundaries) | Government Open Data License - India |
| Constituencies, 2019 reference | github.com/datameet/maps, `india_pc_2019_simplified.geojson` | CC0 |
| Assam (2023), J&K (2022), Ladakh | github.com/shijithpk/2024_maps_supplement, as packaged by yashveeeeeeer/india-geodata | Unlicense |

- All 543 seats match our records by number and name.
- 19,308 PINs, 26,220 pairs. Four PINs (361330, 394270, 394515, 394516) lie outside every outline and are left out.
- Check against a second map (LGD-labelled), outside Assam, J&K, Ladakh, Andhra Pradesh and Dadra Nagar Haveli & Daman Diu, where its numbering or borders are older: the same main seat for 17,210 of 17,281 PINs (99.6%). In 20 its main seat is not among our candidates; most are in Alwar, where ours is right.
- Refused or not usable: data.opencity.in answers 403 to this server; DataMeet's detailed map is CC BY-SA; Susewind's is non-commercial.

## Decisions

- **D-1 Built once, offline.** `backend/scripts/build-pin-constituencies.py` writes `backend/prisma/data/pin-constituencies.json`; `npm run db:seed:pin-codes` loads it. No feed: the Source has `status: "static"`, which the stale-data alert and the freshness view skip.
- **D-2 `PinCodeConstituency` links to `Jurisdiction`**, not to the empty legacy `Constituency` table. The migration moves old pairs and stops rather than drop one it cannot move (live: 0 rows). `DiscoveryService.findRepresentativesByPinCode` reads the new table.
- **D-3 2% of the area** is the least a constituency needs to be a candidate: below it the maps' borders differ, not the PIN area.
- **D-4 Always a choice.** The helper lists the candidates, also a single one, and opens none by itself.

## Not covered

- Assembly Constituencies and Districts are not on record yet (Epics 10 and 11); the page says so for Assembly Constituencies.
- Area is not population: a small part of the area can hold many homes.
- The date of the PIN map is not published; newer PINs are missing.
- The next delimitation needs new maps and a new file.
