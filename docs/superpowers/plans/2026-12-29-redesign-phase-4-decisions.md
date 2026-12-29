# Redesign phase 4: decisions and small leftovers

Released on 2026-12-29 (4a photos and hierarchy, 4b Your area, Constitution, Elections). Each line: the decision, why, and what it costs if wrong.

## Phase 4a, decisions

- Task 1: Wikimedia api.php is disallowed by robots.txt and an exception needs the owner's sign-off — use only allowed addresses (/wiki/<page>?action=raw, the already approved Wikidata query, /wiki/File: pages, upload.wikimedia.org) — cost: about 45 fewer MPs with a photo (P18 only, no article picture).
- Task 1: licence, author and source are checked in the store job (Task 2) from the file page, kept with MediaAsset; the adapter proposes photoUrl only, so the applier does not change — one check for new and old photos — cost: a refused file stays in photoUrl but is never shown.
- Task 1: a file whose source or author is Parliament (sansad.in, loksabha, rajyasabha) is refused whatever licence the uploader gave — we may not use those photos — cost: some MPs show initials.
- Task 1: same seat + only a shared surname goes to review, not auto (a son may follow a father in a seat) — cost: a few more review items.
- Task 1: one data migration registers the commons-photos source (the plan said no migration) — every source has one — cost: none.
- Task 2: Photo = {small, large, licence, author, page}; file name carries the Person id, not the asset id; photosOf takes rows already passed through withSuppression — a photo is dropped when photoUrl no longer matches the stored file — cost: none seen.
- Task 2: the store job runs daily and by script, not also right after each finder run — cost: a new photo shows up to a day later.
- Task 3: PersonPhoto uses a plain img (files are ready-sized; next/image adds script and another cache); the credit shows at size lg, and every photo is on /photo-credits, linked from the footer — cost: small cards carry no credit beside them.
- Task 2: the photo route is cached 1 day in browsers and 5 minutes at the CDN, not "immutable" for a year — a hidden photo must clear — cost: slightly more requests; a browser that already has a hidden photo can keep it a day.
- Task 4: the plan's table says every Chief Minister is appointed by the Governor; Delhi and Puducherry (President) and J&K (Lieutenant Governor) differ by law, so each has its own line and source, plus an 8th label — cost: none known; the owner reads the table.
- Task 4: each line carries a `basis` id naming the exact Article, beside `link`; "same ministry" rests on Article 77(3) and "same court" on Article 216 instead of a list — cost: labels are general, the card's own source shows the list.
- Task 4: a Minister of State whose ministry has no minister on record is put in the Prime Minister's Council; Independent Charge ministers also stand under a Cabinet Minister they assist — cost: 15 people show under two others.
- Task 4: the Vice President, Cabinet Secretary and CIC are not in the chart (no line in the approved table) — cost: they are only on the Power board (CIC nowhere).
- Task 4: a minister whose person record is hidden keeps the office and ministries without a name, so their Ministers of State keep their place; a hidden judge is left out — cost: the ministry of a hidden person stays visible.
- Task 5: no loading.tsx (the /power page has none, and the page waits at most 3 s for data) — cost: a blank wait of up to 3 s on a cold cache.
- Task 5: a card's button is named by its visible text, with the ministries ("Name, Office, N below, ministries"), not the shorter name in the plan — cost: longer to listen to.
- Task 5: the CDN shares only the Union chart until launch; the Courts chart is not shared because an admin sees more there — cost: Courts is slower before launch.
- Task 6: before launch the States tab shows to an admin on the Courts and State charts only; the Union chart is one shared page and cannot know who is looking — cost: an admin reaches States through Courts.
- Final: quotes against the official PDFs — read from the official texts when written (Task 4); the owner's table is the second check — a wrong line label if both miss it
- Final: media volume ownership — checked on the live volume at release, before the store job — photos not saved, caught at once
- Final: faces cut off, stamps as portraits — looked at on the photo sheet before release — an odd-looking photo
- Final: hidden photo stays up to a day in a browser that has it; hidden minister's ministries stay — stand as ruled before
- Final: old photoUrl link still in /api/representatives?id= and some profile readers — older than this change, goes through suppression — none
- Release: owner's gate is sent from the test copy, before the backend goes live — the old live pages would show unapproved photos without credits — costs one extra copy of files and rows to live
- Release: 25 photos that do not show clearly who it is are left out (`unclear-photos.ts`, 7fed175) — a crowd is worse than initials — costs 25 people their photo until a better file exists

## Phase 4a, leftovers

- Final: once launched, a malformed ?code=tn says "could not be loaded" instead of 404
- Final: one failed Union render may be cached by the CDN for up to 2 minutes, as /power already does
- Final: searching for the person already in the middle loses keyboard focus

## Phase 4b, decisions

- Task 1: Surat's winner comes from our sansad.in member record; the Election Commission's page for it answers 404 and the report leaves it out — cost: one name with another source
- Task 2: LS_HISTORY has `largest?` {party, seats, source} instead of required largestParty/largestSeats, and seats come from the PIB handbook — the largest party could be read officially only for 2019 and 2024 (old.eci.gov.in disallows robots, eparlib.sansad.in does not answer) — cost: 1951 to 2014 show turnout and seats without a winner. OWNER: read these by hand if wanted.
- Task 2: BONDS also carries encashedCrore, boughtCrore, from, to — the page must say the period — cost: none.
- Task 2: spellings of one party or company are joined, different companies never — cost: a group's total may look smaller than in the press.
- Task 3: the view is at /api/views/elections/overview, not /api/views/elections — between the backend deploy and the page build the old live page then falls back to empty instead of crashing — cost: an empty Elections page for about a minute at release
- Task 3: rs also carries `vacant` (seats without a current term) and assemblies carry `code` and `source` — the page must say what is vacant and where each result is from — cost: none
- Task 3: shared/src/data/lok-sabha-results.ts stays — prisma/seed.ts, fix-others-seats.ts and the public /api/elections still use it, no page does — cost: old rounded figures remain reachable through that API until phase 5
- Task 3: no MoneySection.tsx; bonds are the last section of Elections.tsx on the shared ResultTable — same markup — cost: none
- Task 3: largest party before 2019 is a dash with a note, not 16 times "Not checked yet" — cost: none
- Task 4: AreaView also carries `states`, `place`, `title`, `slug`, and `q` is a fourth question (constituency or MP) — the plan asks for "State and name as the other two ways" — cost: none
- Task 4: status `choose` for the MLA card after launch, with a link to the assembly picker on /me — a PIN or a Lok Sabha constituency covers several assembly constituencies, so one MLA cannot be named — cost: one more step after launch
- Task 4: GET /api/views/representatives and components/media removed — no page uses them — cost: none
- Task 4: with scripts switched off the page stays on its loading screen, like every page with loading.tsx — cost: visitors without scripts see nothing (as before)
- Task 5: the seed also sets isRepealed and the Part of each Article, and adds Parts VII and IXB — the old table had 127 Articles and lacked both — cost if wrong: re-run the seed.
- Task 5: list nesting comes from the marks (1)/(a)/(i)/(A), not from the printed indent — the indent slips at page turns — cost if wrong: a list one step too deep or shallow, words unaffected.
- Task 6: the list of Parts also carries the amendment and case notes — the filter counts and lists need them — a slightly bigger first answer.
- Task 6: the new list is at /api/views/constitution/parts, not /api/views/constitution — cached answers of the old shape crashed the new page during a release — one more address.
- Task 6: the page opens at the Preamble — it is the start of the Constitution — one more click to Article 1.
- Task 6: 20 amendment notes and 26 case notes rewritten or corrected, two duplicate cases merged, words struck down by courts explained above the Article — the old notes had wrong names and citations — a lawyer has not read them.
- Task 6: doctrine cases corrected: harmonious construction now names Venkataramana Devaru (1957); implied powers names no case (Madan Gopal Kabra is about retrospective tax) — the rest were not each looked up — a wrong case name could remain.
- Task 6: all page titles lost a doubled "| LokTantra", old pages included — one shared defect — none.
- Final: minors 1 to 10 of the review re-graded into the pass — each put a false, unsourced, private or one-sided line in front of a visitor, or lost what was on the screen — a larger diff.
- Final: text is the Ministry's edition of 10 September 2026, with our note above the eight Articles the 107th Amendment changed — no official edition with the 107th exists — if the Act's start date was not notified, those notes are early; one site had not found the notification.
- Final: Home's PIN box opens Your area instead of answering in place — one place answers, less code — one more page load.
- Final: /api/graph 500 without Neo4j on the test server stands — no page uses it — none.
- Final: Ask and the assistant were not called in the review; not changed in 4b — a fault there would be an old one.
- Final: the older "In plain words" notes were not all fact-checked; 54, 72, 81, 148, 163, 170 corrected — an old note may still be wrong.
- Final: 2024 results were not compared again with the Commission's site; they come from its report 33 by script — a reading error could remain.
- Final: Lighthouse not run again after the fixes; script sizes measured (all under the limit) — a slower paint would go unseen until the live check.
- Final: pages with COVERAGE_PUBLIC on were not looked at — they come in phase 5 — a layout fault could wait there.

## Phase 4b, leftovers

- Task 6: Lighthouse's simulated paint time jumps between 1.2 s and 3 s when the machine is busy; with real throttling 1.8 to 2.1 s.
- Final: unused readers in lib/data/constitution.ts and parties.ts, and /api/representatives/discover without a page user — phase 5 removal.
