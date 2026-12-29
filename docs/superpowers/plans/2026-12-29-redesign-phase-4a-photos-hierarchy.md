# Photos and Hierarchy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** People show a real, credited photo where a free one exists, and `/power/hierarchy` shows who works under whom, in the manner of the Microsoft Teams organization view.

**Architecture:** An updater adapter finds each person's Wikimedia Commons photo with its author and licence. A worker job stores small copies on our server, and every view returns our own address. The hierarchy is one flat list of nodes from a new backend view; a pure model in the browser works out who is above and below.

**Tech Stack:** Fastify 5, Prisma, BullMQ worker, sharp, Next.js 16, React 19, Tailwind 4 on Astryx tokens, Vitest, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-29-refract-dusk-redesign-design.md`, and "For the owner" below, which is the approved design for the two parts the spec does not cover.

## For the owner

**What changed since you approved the design**

1. **Parliament's photos cannot be used.** You chose to link to them. Their server tells browsers not to show them on other sites, and a test on our live site was blocked. Sending them through our server would sidestep that block, so this plan does not. Task 7 has a letter asking both Secretariats for permission; if they agree, their photos become one more source.
2. **Openly licensed photos, stored on our server, with author and licence.** Measured on 2026-12-29 from Wikipedia's member lists:

   | Group | People found | Free photo |
   |---|---|---|
   | Lok Sabha MPs | 543 | 316 |
   | Rajya Sabha MPs | 248 | 134 |
   | MLAs, Uttar Pradesh | 419 | 70 |
   | MLAs, Maharashtra | 301 | 78 |

   Everyone else gets a card with initials. The 669 photos already on record are stored too, so they stop failing.
3. **State ministers are not on our record yet**, only Governors and Chief Ministers. 34 Tamil Nadu ministers wait in your Review Queue; no other State has been loaded. A State chart stops at the Chief Minister and says so.
4. **Your checks before release:** a sheet of all new photos with names, to spot a wrong face; and the list of line labels with their Articles.

**What the hierarchy shows**

- Three charts: **Union**, **Courts**, **States**. States stay admin-only until `COVERAGE_PUBLIC` is on, as do the High Court judges.
- The chosen person is in the middle on a large card with photo, office, ministries and start date. Above: the chain to the top. Below: a grid of the people under them. Tap one to move there; Back returns.
- Each line has a label that says what it is, because most of these people are not each other's boss.

| From | To | Label | Source |
|---|---|---|---|
| President | Prime Minister | Appointed by the President | Article 75(1) |
| Prime Minister | Cabinet Ministers, Ministers of State (Independent Charge) | In the Council headed by the Prime Minister | Article 74(1) |
| Cabinet Minister | Ministers of State of the same ministry | Same ministry | Cabinet Secretariat list, the term's own source |
| President | Chief Justice, Attorney General, CAG, Chief Election Commissioner, UPSC Chairman | Appointed by the President | Articles 124(2), 76(1), 148(1), 324(2), 316(1) |
| Chief Justice of India | Chief Justices of High Courts | Appeals go to the Supreme Court | Articles 132 to 136 |
| Chief Justice of a High Court | Its judges | Same court | the court's own list |
| President | Governor | Appointed by the President | Article 155 |
| Governor | Chief Minister | Appointed by the Governor (Delhi, Puducherry: by the President; Jammu and Kashmir: by the Lieutenant Governor) | Article 164(1), 239AA(5), Act 20 of 1963 s. 45(1), Act 34 of 2019 s. 54(1) |
| Chief Minister | State ministers | In the Council headed by the Chief Minister | Article 163(1) |

## Global Constraints

- First-load script at most 204,800 bytes on `/power/hierarchy`; largest paint at most 2.5 s; layout shift at most 0.1; main thread blocked at most 200 ms.
- Astryx components only behind `dynamic()`; text in `frontend/messages/en.json`; no `saffron`, `navy`, `chakra` or `slate` class in new code.
- Never request an image from `sansad.in`. No photo without a known author and a licence in this list: `CC0`, `Public domain`, `CC BY *`, `CC BY-SA *`, `GODL-India`.
- A photo is matched by constituency (or State for the Rajya Sabha) and name, never by name alone. Doubt goes to the Review Queue.
- Wikimedia: one request at a time through `httpGet`, 50 titles a request, `Retry-After` obeyed.
- Facts are read only through `lib/data/*` with `withSuppression()`. A hidden `Person.photoUrl` hides the stored file too.
- Views use `FACT_REVALIDATE` and `apiGetSoon` or `coverageGet`. Live data is changed only after `backup-db.sh`. Schema changes are migrations; this plan needs none (`MediaAsset` exists and is empty).
- `prefers-reduced-motion` stops the move between people. Tap targets are at least 44 px.

## Review Focus

1. Two people with the same name (26 are named Ajay Kumar): each has their own photo or none.
2. `/power/hierarchy?at=<unknown>` or a person who left office: the chart opens at the top with a short notice.
3. A Minister of State with two ministries: shown under both Cabinet Ministers; the chain above follows the one the reader came from, else the first.
4. The Prime Minister holds ministries himself: Ministers of State in his ministries are under him, and nobody disappears.
5. The backend is slow or down: the page says the chart could not be loaded, with a link to the Power board.

---

### Task 1: Find free photos

**Files:**
- Create: `backend/src/lib/updater/adapters/commons-photos.ts`, test `backend/src/lib/updater/adapters/__tests__/commons-photos.test.ts`, fixtures in `__fixtures__/commons-photos/`
- Modify: `adapters/index.ts`, `backend/src/lib/updater/apply/person.ts`, `docs/etl-pipelines.md`

**Interfaces:**
- Produces: `commonsPhotos: SourceAdapter` (id `commons-photos`, cadence `20 2 * * 6`); `readMembers(wikitext: string): { seat: string; article: string }[]`; `licenceOk(short: string): boolean`. A proposal is `person` / `update` with `{ photoUrl, photoLicence, photoAuthor }`; the applier writes the last two to `fieldProvenance.photo.licence` and `.author`, and they are not Person columns.

- [x] **Step 1: Failing tests.** `readMembers` on saved wikitext gives seat and article per row, and a vacant row gives none. `licenceOk("CC BY-SA 4.0")` and `licenceOk("Public domain")` are true; `"Fair use"`, `""` and `"CC BY-NC 4.0"` are false. Same seat and a shared surname gives one proposal; same seat and a different name gives a `review` one; the same name at another seat gives none. A person whose `photoUrl` is suppressed gets none. A person who already has a photo with a known licence gets none.
- [x] **Step 2:** Run `npm test -w backend -- commons-photos`. Expected: FAIL, module not found.
- [x] **Step 3: Implement.** Sources: "List of members of the 18th Lok Sabha", "List of current members of the Rajya Sabha", and for the people who have a Wikidata id, property P18. Then `imageinfo` with `extmetadata` for `LicenseShortName` and `Artist` (tags stripped). Keep the P18 file first, the article's free page image second; the second always goes to review unless the file name holds the person's surname.
- [x] **Step 4:** Applier test: licence and author reach `fieldProvenance.photo`; undo restores the old photo. Run the updater tests. Expected: PASS.
- [x] **Step 5: Commit** `feat(photos): find free photos with author and licence`.

### Task 2: Store and serve them

**Files:**
- Create: `backend/src/lib/media/person-photos.ts`, `backend/src/worker/store-photos.ts`, `backend/src/lib/data/photo.ts`, tests beside each
- Modify: `backend/src/routes/media.ts`, `backend/src/worker/index.ts`, `docker-compose.vm.yml` (volume `media:/data/media`, `MEDIA_DIR=/data/media` for backend and worker), `backend/src/lib/data/{power,person,representatives}.ts`, `backend/src/lib/services/discovery.service.ts`

**Interfaces:**
- Produces: `storePersonPhoto(personId: string): Promise<"stored" | "skipped" | "failed">`; `photosOf(ids: string[], s: Suppressions): Promise<Map<string, Photo>>` with `Photo = { small: string; large: string; credit: string; page: string }` in `shared/src/types/photo.ts`; `GET /api/media/photo/:name` where `name` is `<asset id>-<128|400>-<first 8 of checksum>.webp`.

- [x] **Step 1: Failing tests.** A stored photo gives two WebP files and one `MediaAsset` with the Commons page as `sourceUrl`; a second run is `skipped`; an unknown licence is `skipped`; a 429 leaves the person for the next run. The route sends `image/webp` with `max-age=31536000, immutable`, answers 404 for a hidden photo, a wrong checksum and `../`. `photosOf` leaves out people without a stored file, so no view returns a Wikimedia address.
- [x] **Step 2:** Run them. Expected: FAIL.
- [x] **Step 3: Implement** with the existing `generateVariant` (`avatar` 128, `card` 400, cropped with sharp's `attention`), `validateImageBuffer` and `uploadObject`. The job runs daily and once after each `commons-photos` run, one file a second.
- [x] **Step 4:** Replace `photoUrl` with `photo: Photo | null` in the wire types of the four readers. Run the backend suite and both type checks. Expected: PASS, with frontend type errors listed for Task 3 only.
- [x] **Step 5: Commit** `feat(photos): store photos on our server and serve them`.

### Task 3: One way to show a person

**Files:**
- Create: `frontend/src/components/ui/PersonPhoto.tsx`, `frontend/src/app/photo-credits/page.tsx`, `backend/src/routes/views/photo-credits.ts`, tests beside each
- Modify: `components/power/OfficePanel.tsx`, `components/coverage/PersonTemplate.tsx`, `components/representatives/RepresentativeDiscovery.tsx`, `components/admin/SuppressionAdmin.tsx`, `components/shell/AppShell.tsx` (footer link)
- Delete: `components/media/EntityAvatar.tsx`, `components/media/MediaImage.tsx` if nothing uses them after this

**Interfaces:**
- Produces: `PersonPhoto({ name, photo, size }: { name: string; photo: Photo | null; size: "sm" | "md" | "lg" })`, 40, 64 and 128 px.

- [x] **Step 1: Failing tests.** With a photo: an `img` with width, height, `loading="lazy"` and empty `alt` (the name is beside it). Without: initials on a neutral token colour, never a party colour. `lg` shows the credit as a link to the Commons page. Credits page lists person, author, licence, 100 a page.
- [x] **Step 2–4:** Run (FAIL), implement, run (PASS), plus `npm run typecheck -w frontend`.
- [x] **Step 5: Commit** `feat(photos): one photo component, with credits`.

### Task 4: The hierarchy data

**Files:**
- Create: `shared/src/data/hierarchy-links.ts`, `shared/src/types/views/hierarchy.ts`, `backend/src/lib/data/hierarchy.ts`, `backend/src/routes/views/hierarchy.ts`, tests beside each

**Interfaces:**
- Produces:

```ts
export type LinkId = "appointed-president" | "council-pm" | "same-ministry" | "appeals" | "same-court" | "appointed-governor" | "council-cm";
export interface HierarchyNode {
  id: string;               // office slug, or the Tenure id for one of many holders
  office: string; name: string | null; slug: string | null; photo: Photo | null;
  ministries: string[]; since: string | null; sourceUrl: string | null;
  up: { id: string; link: LinkId }[]; // first = the default chain; empty = top
}
export interface HierarchyView { chart: "union" | "courts" | "state"; title: string; nodes: HierarchyNode[] }
```

- `ministryOf(portfolio: string): string | null` in `backend/src/lib/data/hierarchy.ts`.
- `GET /api/views/hierarchy?chart=union|courts` (public; `courts` leaves out High Court judges while the flag is off) and `GET /api/views/hierarchy/state/:code` (`requireCoveragePublic`).

- [x] **Step 1: Failing tests.** `ministryOf` gives "Education" for "Minister of Education", "Minister of State in the Ministry of Education" and "Minister of State (Independent Charge) of the Ministry of Education"; "Space" for "Department of Space" and "Minister of State in the Department of Space"; null for "All important policy issues". With a fixture copied from the 129 live portfolios: every one of the 66 ministers has at least one `up`; a Minister of State in "Personnel, Public Grievances and Pensions" or the Prime Minister's Office is under the Prime Minister; one with two ministries has two. An office with no holder has `name: null`. A hidden person leaves the office with `name: null`. Every `LinkId` has a label, a quote and an official address (the same gate test as `office-links.test.ts`).
- [x] **Step 2–4:** Run (FAIL), implement, run (PASS). The view for the live data is under 60 KB before compression.
- [x] **Step 5: Commit** `feat(hierarchy): who is under whom, with the reason for each line`.

### Task 5: The chart

**Files:**
- Create: `frontend/src/lib/power/hierarchy-model.ts`, `frontend/src/components/power/{HierarchyChart,HierarchyCard,PowerTabs}.tsx`, `frontend/src/app/power/hierarchy/{page,loading}.tsx`, `frontend/e2e/hierarchy.spec.ts`, unit tests beside each
- Modify: `frontend/src/app/power/page.tsx` (tabs), `frontend/next.config.mjs` (`FACT_CACHE` path), `messages/en.json`

**Interfaces:**
- Consumes: `HierarchyView`, `Photo`, `PersonPhoto`, `apiGetSoon`, `coverageGet`.
- Produces: `chainOf(nodes, id, via?): HierarchyNode[]` (top first, stops on a loop), `underOf(nodes, id): { link: LinkId; nodes: HierarchyNode[] }[]`, `parseAt(params, nodes): { at: string; via: string | null; notice: "unknown" | null }`, `findPeople(q, nodes)`. Address: `/power/hierarchy?chart=union&at=pm&via=president`.

- [x] **Step 1: Failing model tests.** The five Review Focus cases, a loop in the data, and search by name, office and ministry.
- [x] **Step 2–3:** Run (FAIL), implement the model, run (PASS).
- [x] **Step 4: Failing component tests,** then build: tabs "Board" and "Hierarchy"; chart switch (States only when the page got that data); search; chain above, joined by a line with its label; centre card (`h2`, `PersonPhoto` `lg`, office, ministries, since, source, "Open profile" when the coverage pages are public); below, one titled group per label with a count, cards in 4, 3 and 1 columns at 1440, 768 and 390 px; "Nobody below on our record" when empty, and for a State "Its ministers are not on our record yet". Each card is one button named "Name, office, N below".
- [x] **Step 5: Movement.** A tap uses `history.pushState`, moves focus to the centre card and announces it. Cards move with `<ViewTransition>` for `--dur-move`; none under reduced motion.
- [x] **Step 6: Browser tests** in both themes, phone and desktop: President → Prime Minister → a Cabinet Minister → a Minister of State, then Back three times; keyboard only; no sideways scroll at 320, 390, 768 and 1440; axe finds nothing serious; no request to `wikimedia.org` or `sansad.in`.
- [x] **Step 7: Commit** `feat(hierarchy): the organization view`.

### Task 6: States and courts, for admins until launch

**Files:** Modify `HierarchyChart.tsx`, `app/power/hierarchy/page.tsx`; tests beside each.

- [x] **Step 1: Failing tests.** `?chart=state&code=IN-TN` with the flag off is a 404 for a visitor and a chart for an admin, with `noindex`; the State picker lists 36 and marks none as missing; Courts shows judges to an admin only.
- [x] **Step 2–4:** Run (FAIL), implement with `coverageGet`, run (PASS).
- [x] **Step 5: Commit** `feat(hierarchy): States and courts behind the coverage flag`.

### Task 7: The letter

**Files:** Create `docs/legal/2026-12-photo-permission-letter.md`.

- [x] **Step 1:** One page to each Secretariat: who asks (blank for the owner's name and contact), what LokTantra is, which photos (current members, 400 px, credited, with a link back), that a photo is removed on request, and what we ask for (written permission, and whether they prefer another file source). The owner sends it.
- [x] **Step 2: Commit** `docs: letter asking Parliament for photo permission`.

### Task 8: Review and release

- [x] **Step 1:** Backend, frontend and browser suites, type checks, lint, boundaries, build, Lighthouse on `/power/hierarchy`, `/power` and `/representatives`; sizes into spec section 8.
- [x] **Step 2:** One whole-branch review by a fresh reviewer; one fix pass.
- [x] **Step 3: Backend live.** `backup-db.sh pre-photos`, deploy with the `media` volume, queue `commons-photos`. If the run is held by the update guard, read its counts before approving. Then the store job.
- [x] **Step 4: Owner's gate.** Send the photo sheet and the label table. No page goes live before approval. A wrong face is hidden at `/admin/suppressions`.
- [x] **Step 5:** Push the pages, then check live: the walk in Task 5 step 6, photos on `/representatives` and `/power`, `/photo-credits`, no console errors, CDN HIT.
- [ ] **Step 6:** Tell the owner how many people have a photo in each group, and what stayed out.

---

## Not in this plan

- Photos of MLAs and judges beyond those we already have a Wikidata id for: one Wikipedia list per State, a data task that follows.
- Loading State ministers: 30 States wait for their rosters.
- Your area, Constitution, Elections (phase 4) and all other pages (phase 5): the next two plans.
- The old `image-ingest` queue, which guesses addresses: removed in phase 5.
