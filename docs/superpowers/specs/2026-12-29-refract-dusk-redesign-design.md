# LokTantra redesign: Refract by day, Dusk by night

- **Date:** 2026-12-29
- **Status:** approved in chat on 2026-12-29 with one change: Astryx is the design system
- **Replaces:** the visual direction (Gazette), section 5 (information architecture) and section 11 (rollout) of `2026-12-15-ui-redesign-design.md`. That document's answer card, `/api/ask` contract, i18n rules and user (Aman, on a phone) still apply.
- **Replaces for the Power view:** the canvas, node and edge visuals in `_bmad-output/planning-artifacts/ux-designs/*/DESIGN.md`. Its neutrality and accessibility rules still apply.
- **Comps:** https://claude.ai/artifact/C31zsXc22sm7YmrTco9LUA (A is light, B is dark)

## 1. Intent

The owner finds the app slow, confusing and not usable, and wants a premium app with glass and spatial depth, a visible way to sign in as admin, and a power graph people understand.

What the scan on 2026-12-29 found:

| Problem | Cause |
|---|---|
| Taps feel dead | No route has a `loading.tsx`. Server response was 0.5 to 1.5 s on most pages |
| Pages are rendered on every visit | `/constitution`, `/elections`, `/judiciary`, `/learn` and `/representatives` answer `private, no-store`; only the data behind them is cached |
| Looks half-finished | Only the shell and Ask use the December tokens; 110 components still use the older slate, saffron or glass classes |
| Pages cannot be found | About a dozen routes are not in the main navigation |
| No sign-in on phones | `TopNav` is `hidden md:block` and is the only place `UserMenu` is shown |
| GPS search cannot work | `middleware.ts` sends `Permissions-Policy: geolocation=()`, and there is no constituency boundary data to look a point up in |
| Seat totals disagree | `/elections` adds up `PartyElectionResult` (548 seats) with alliance lists typed into `ParliamentSeats.tsx`; `/graph` shows 543 from other numbers |
| Power graph is confusing | See section 5 |

## 2. Goals, non-goals, anti-goals

**Goals**
1. Every tap gives visible feedback within 100 ms.
2. A first-time visitor can say who appoints and who can remove the Chief Election Commissioner within one minute.
3. An admin can sign in and reach the console from any screen size.
4. Every public page uses one design system, in light and dark.

**Non-goals:** Hindi content, geographic maps (decision D32), new data feeds, turning on `COVERAGE_PUBLIC`, changing the answer engine, native apps.

**Anti-goals.** The redesign has failed, even if it looks good, if:
- glass makes text hard to read or scrolling jerky on a mid-range Android phone;
- any colour, size or position favours a party or a person;
- a relationship between offices is shown without a checked source.

## 3. Approaches considered

**Visual direction**

| Option | Trade-off |
|---|---|
| **Refract light + Dusk dark (picked by the owner)** | Two moods in one system; the scene, tokens and fonts change with the theme, the layout does not |
| Ribbon | Fastest and calmest, least glass |
| Gazette (today) | Rejected in use |

**Building it** (proposed by Claude, no objection from the owner)

| Option | Trade-off |
|---|---|
| **Place by place in the same app** | Always shippable. Old and new pages coexist until phase 5 |
| New frontend from zero | Clean start, but loses tested auth, admin, coverage pages and answer cards |
| Restyle the old pages only | Cheapest, but keeps the confusing structure |

**Power view** (proposed by Claude, no objection from the owner)

| Option | Trade-off |
|---|---|
| **Fixed board of cards, plain HTML and SVG lines** | Same place every time, readable, light, works with screen readers. Limited to a designed set of offices |
| Keep Cytoscape, clean the data | Free exploration, but still a moving network and a heavy download |
| 3D scene | Impressive once; slow on phones and hard to read |

## 4. Structure

### 4.1 Five places

| Place | Route | Takes in |
|---|---|---|
| Home | `/` | Ask, `/a/[slug]` |
| Power | `/power` | `/power-explorer`, `/graph`, `/atlas`, `/timeline`, `/democracy-live` |
| | `/power/courts` | `/judiciary` |
| | `/power/administration` | `/bureaucracy` |
| Your area | `/me` | `/representatives`, `/parties`, `/place/[code]` |
| Constitution | `/constitution` | `/acts` |
| Elections | `/elections` | `/funding` |

- **Guides** (`/guides`) lists `/learn`, `/simulator` and `/citizen-action`. It is linked from Home and the footer, not the main navigation.
- `/p`, `/o`, `/place`, `/groups`, `/coverage`, `/report` and the legal pages keep their URLs and get the new design.
- Each old URL gets a permanent redirect in `next.config.mjs` when its replacement ships, not before.
- Content that only repeats another page is dropped. Content found nowhere else moves. Each phase's plan lists what is dropped, so the owner sees it before it goes.

### 4.2 Navigation and sign-in

- **Phone:** a top bar with the name and the account button; a floating bottom bar with the five places. The second Ask bar pinned above the bottom bar goes away; a search icon in the top bar opens Ask instead.
- **Desktop:** one floating bar with the name, five places, search (Ctrl K) and the account button.
- **Account button, on every screen size.** Signed out: "Sign in". Signed in: initials, opening a menu with name, theme (System, Light, Dark) and Sign out. An `ADMIN` also sees "Admin console" and "Review queue". Signed-out visitors change the theme from the footer.
- `/admin` is open to `ADMIN` only, as in the middleware, so the menu stops offering it to a `MODERATOR`.
- Signing in from the account button returns an admin to `/admin` and anyone else to the page they were on. An explicit `callbackUrl` still wins.
- There is no separate "admin login" link for the public: it would only advertise the door.

### 4.3 The main journey

1. Aman opens a shared answer or Home and asks a question.
2. The short answer shows, with its Article.
3. "See it in Power" opens the board with that office selected (`/power?office=eci`).
4. He taps who appoints it, then who can remove it.
5. He enters a PIN code and gets his own MP.

## 5. Power

### 5.1 Why today's graph confuses

- Each main office is two boxes: the institution and the seat ("Prime Minister" and "Prime Minister of India").
- "Reports to" is not a researched fact. `backend/scripts/seed-neo4j.ts` creates it from every record's parent, so the President "reports to" the Constitution and the Vice President "reports to" the President.
- Parliament is missing, though most accountability runs through it.
- Each box repeats a long source line, and pairs of boxes have arrows both ways.

### 5.2 The board

- **Three columns:** Government, Parliament, Courts and watchdogs. The Constitution is a base line under all three, not an office.
- **One card per office:** office name, holder, photo if there is one. First set: President, Prime Minister, Council of Ministers, Cabinet Secretary, Attorney General; Vice President, Lok Sabha, Rajya Sabha; Supreme Court, Election Commission, Comptroller and Auditor General, Union Public Service Commission. NITI Aayog and Governors are reached from the Government and Your area pages, because they are not in this set of national constitutional checks.
- **Tap a card:** it lifts, linked cards stay bright and each carries a plain label, unlinked cards dim. One line per linked office. Tapping again, or Escape, clears the choice.
- **Five kinds of link:** appoints, elects, answers to, chairs, reports to. Two line colours only: what this office does to others, and what others do to it. The label carries the meaning, so colour is never the only signal.
- **Detail panel:** holder and since when, each link with its Article, how the holder can be removed, how long the term is, and sources. Desktop: a side panel. Phone: a bottom sheet over the board.
- **On a phone** the columns become groups of two cards per row, with labels and no lines.
- **First visit:** nothing is dimmed, and one line says "Tap an office". No tour.
- **Time travel stays,** as a compact slider under the board that snaps to known events. Holders change in place and cards do not move. An office that did not exist on that date says so. The date is in the URL (`?on=`).
- **Search** finds an office or a holder on the board and selects the card.

### 5.3 Data

- **Links:** one typed file, `shared/src/data/office-links.ts`: from, to, kind, Article, short quote, source URL, and optional start and end dates. Removal and term text live beside it under the same rule.
- **Release gate:** every entry is checked against the Article text already in the `ConstitutionArticle` table or an official source, and a test fails if an entry has no source. The comp's links are a starting draft, not verified facts. The owner reads the full list once before release.
- **Holders by date** still come from `GET /api/graph/temporal`, whose tenure rules and suppression already work. The institution and seat are merged into one card in the client.
- `seed-neo4j.ts` reads its links from the same file and stops creating `REPORTS_TO` from parent records. The live graph is corrected by a small script that touches only those links, not by a full re-seed, which is currently unsafe (see the host notes).
- Cytoscape, D3 and Recharts are removed when their last user goes.

## 6. Other places

- **Home:** the Ask box, two suggested questions, "Who represents you" (PIN code), "In office today" (three holders, always the same three offices), one Article picked by date from a fixed list. No news and no trending list.
- **Your area:** PIN code, State or name leads to your MP, MLA, Chief Minister and Governor as four equal cards. MPs already work for the public by State and PIN. MLAs and place pages stay behind `COVERAGE_PUBLIC`; until it is on, those cards say "Not published yet" and link to the coverage page. The current-location option is removed; PIN code covers it.
- **Constitution:** a reader first (Parts on the left, text in the middle, linked cases and amendments on the right; one column on a phone), with Preamble, Rights, Amendments, Cases and Doctrines as filters rather than nine tabs.
- **Elections:** opens on the latest Lok Sabha result, then history, States and funding. One dataset feeds every seat figure, and a test fails if a House total is not its real strength. (Cause of the 548: `seed.ts` adds a separate "Left" row for 2014, 2019 and 2024 without taking those seats out of "Others". Phase 1 corrects it.) The three sets of alliance totals now on the site disagree: 293/234/16 on `/graph`, 298/232/13 in the State table, 268/192/88 on the hemicycle. Alliance totals are shown only where the data has a dated source.
- **Party colour:** parties appear as text plus the neutral violet dots already defined. The orange and blue fills go.
- **Admin:** same tokens, solid surfaces, no scene behind it, denser spacing. Function does not change.

## 7. Design system

### 7.1 Two themes, one layout

| | Refract (light) | Dusk (dark) |
|---|---|---|
| Scene | Sunlight through a jaali screen on plaster | Evening sky with a domed capital skyline |
| Ground | `oklch(98.2% .006 95)` | `oklch(19% .02 268)` |
| Ink | `oklch(23% .035 245)` | `oklch(96% .006 75)` |
| Second ink | `oklch(38% .035 245)` | `oklch(84% .012 262)` |
| Accent | `oklch(46% .12 236)` deep water blue | `oklch(80% .10 274)` periwinkle |
| Second signal | `oklch(50% .13 45)` clay | `oklch(84% .10 62)` apricot |
| Card radius | 22 px | 18 px |
| Type | Funnel Display, Funnel Sans | Wix Madefor Display, Wix Madefor Text |

- The home layout follows A in both themes. Dusk's side-by-side home from the comp is not used, so a theme switch never moves things.
- Each theme loads only its own fonts. Devanagari falls back to Noto Sans Devanagari, checked against real Hindi strings.
- **Which theme shows:** the device setting, unless the person picks one. The current code saves "light" for everyone on first visit, so a new storage key is used and the old value is ignored. A small inline script sets the theme before the first paint, so there is no flash.

### 7.2 Glass rules

1. **Three surfaces.** *Glass* (blurred): navigation, Ask box, sheets and side panel. *Clear* (translucent, not blurred): home cards. *Solid*: board cards, tables, long text and all of admin.
2. At most three blurred surfaces on screen, and never one that scrolls inside a list.
3. The bending "liquid" edge is an extra for Chromium desktop browsers on the navigation and Ask box. Others get plain frosted glass.
4. `prefers-reduced-transparency`, `prefers-contrast: more` and browsers without `backdrop-filter` get solid surfaces.
5. The scene is a static image per theme, under 40 KB, fixed behind the page. No canvas loop and no video. It fades under text and shows on Home, Power and sign-in only; reading pages get the plain ground.
6. Text on glass meets 4.5:1 against the lightest and darkest part of the scene behind it.

### 7.3 Depth and motion

- Depth has one meaning: nearer is what you chose. Ground, cards, chosen card, sheet.
- Movement is 150 to 320 ms, on `transform` and `opacity` only. Page changes use the browser's View Transitions where supported.
- `prefers-reduced-motion` makes every change instant.

### 7.4 Components

**Astryx is the design system** (owner's decision, 2026-12-29).

- Packages: `@astryxdesign/core` and `@stylexjs/stylex`, with `@astryxdesign/cli` for development, all pinned to one exact version because Astryx is in beta. Tailwind 4 stays for layout. Resort CRM runs the same pair, so its layer order and build steps are the reference.
- One theme file, `frontend/theme/loktantra.ts`, holds every colour as a `[light, dark]` pair: Refract first, Dusk second. Fonts and card radius differ per theme and are set as CSS variables per mode, which is checked first in phase 2.
- Used for: buttons, fields, dialogs, bottom sheet, menus, tabs, tooltips, tables, slider, skeletons, empty states and the Ctrl K palette. Change a component's look in the theme file, not on pages.
- Built by us: the scene, the glass surface, the Power board and the answer card. Astryx has no equivalent.
- The present wrappers in `frontend/src/components/ui/` move to Astryx one at a time and keep their names and props where possible, so pages need few changes. Radix packages are removed when their last user goes.
- **Cost, measured on 2026-12-29:** Home has 19 KB of script left under the limit in section 8, and one Astryx button costs 56 KB in the first load. So its tokens are used everywhere, its components load only when a person opens something (menus, dialogs), and first-load buttons and fields stay our own small wrappers drawn with the same tokens. The numbers are in the phase 2 plan.
- 21st.dev and Hairline are used for single pieces, matched to these tokens.

No emoji as icons, no tracked capitals, no coloured badge rows above headings, no technology names shown to visitors.

## 8. Speed

| Measure (simulated mid-range phone, 4G) | Now | Limit |
|---|---|---|
| Visible feedback after a tap | none until the server answers | 100 ms |
| Main thread blocked on Power | about 1,000 ms | 200 ms |
| Largest paint | 1.5 to 1.9 s on most pages | 2.5 s |
| Layout shift | up to 0.035 | 0.1 |
| Script on first load | 179 to 405 KB (compressed) | 200 KB |

After phase 1, on the live site on 2026-12-29 (Pixel 7 size, 4 times CPU slowdown, no network slowdown, 3 loads each, so not the same method as "Now"): Power painted its largest item in 256 to 684 ms and blocked the main thread for 191 to 1,019 ms; Elections 692 to 824 ms and 165 to 217 ms. A tap from one hub to another shows the loading state in under 100 ms. Phase 3 still has to fix the Power blocking.

After phase 2, Lighthouse on a local build with real data on 2026-12-29 (simulated mid-range phone, middle of 3 loads):

| Page | Largest paint | Layout shift | Script | Everything |
|---|---|---|---|---|
| Home | 1.07 s | 0.041 | 182 KB | 310 KB |
| Your area | 1.07 s | 0.001 | 191 KB | 306 KB |
| Elections | 1.22 s | 0.002 | 194 KB | 306 KB |
| Constitution | 1.37 s | 0.001 | 241 KB, over the limit, phase 4 | 394 KB |
| Power | 1.07 s | 0.004 | 322 KB, over the limit, phase 3 | 611 KB, was 898 KB |

Saffron and slate classes on old pages still fall under 4.5:1 in places (white on saffron 2.8:1, small slate text on dark cards 3.3:1), as before phase 2. They go with the pages in phases 3 to 5. axe leaves some of them undecided instead of failing them, so do not trust a clean axe run there.

After phase 3, the same method on a local build with test data on 2026-12-29 (one load for Home, Power and Your area; the middle of 3 for Constitution and of 5 for Elections):

| Page | Largest paint | Layout shift | Main thread blocked | Script | Everything |
|---|---|---|---|---|---|
| Home | 1.1 s | 0.041 | 60 ms | 182 KB | 296 KB |
| Power | 1.1 s | 0.012 | 50 ms | 184 KB, was 322 KB | 293 KB, was 611 KB |
| Your area | 1.1 s | 0.002 | 40 ms | 183 KB | 291 KB |
| Elections | 1.2 s | 0.001 | 60 ms | 186 KB | 295 KB |
| Constitution | 1.4 s | 0.003 | 40 ms | 234 KB, over the limit, phase 4 | 380 KB |

Elections and Constitution sometimes score 2.9 to 3.2 s (2 of 5 loads without the page fade, 1 of 5 with it, for Elections). In those loads the loading placeholder painted first; the real paint was under 0.5 s.

After phase 4a, the same method on a local build with a copy of the real data on 2026-12-29 (one load each):

| Page | Largest paint | Layout shift | Main thread blocked | Script | Everything |
|---|---|---|---|---|---|
| Hierarchy, Prime Minister and 34 ministers | 1.2 s | 0.002 | 160 ms | 187 KB | 294 KB |
| Hierarchy, first view | 1.1 s | 0 | 80 ms | 187 KB | 295 KB |
| Power | 1.2 s | 0.010 | 80 ms | 187 KB | 313 KB |
| Your area | 1.1 s | 0.002 | 40 ms | 184 KB | 296 KB |

After phase 5a, the same method on a local build with a copy of the real data on 2026-12-29 (one load each, Administration three):

| Page | Largest paint | Layout shift | Main thread blocked | Script | Everything |
|---|---|---|---|---|---|
| Home | 0.6 s | 0.041 | 90 ms | 191 KB | 306 KB |
| Courts | 1.2 s | 0.002 | 60 ms | 191 KB | 303 KB |
| Administration | 1.2 s | 0.002 | 20 ms | 180 KB | 290 KB |
| Guides | 1.1 s | 0.002 | 30 ms | 180 KB | 276 KB |
| A guide with a letter | 1.1 s | 0.002 | 50 ms | 182 KB | 284 KB |
| A lesson with questions | 1.1 s | 0.002 | 40 ms | 182 KB | 290 KB |

- Each hub route gets a `loading.tsx`. Pages that answer 404 (`/p`, `/o`, `/place`, `/me`, `/groups`, `/a`, `/report`) do not, because a loading state sends status 200 before the page can say 404. Their links show a pending state instead (phase 4).
- Public pages without personal data become cacheable at the CDN. Two rules hold: a hidden Fact leaves every cached page within 10 minutes, and `next build` never calls the backend. How to do this on Vercel is tested first in phase 1, because `next.config.mjs` headers were seen not to apply to dynamic pages.
- The blocked Google Fonts `@import` in `globals.css` is removed.
- The Lighthouse check covers Home, Power, Your area, Constitution and Elections, not only Home.

After phase 4b, on a local build with test data on 2026-12-29: script on first load is Home 181 KB, Your area 173 KB, Constitution 174 KB, Acts and Bills 171 KB, Elections 173 KB (compressed; limit 200 KB). Before the last fixes, Constitution started to paint at 1.2 s and shifted by 0.02 at most.

After phase 5, the same method on a local build with a copy of the real data on 2026-12-29 (one load each, Elections three). Record pages were measured with `COVERAGE_PUBLIC` on:

| Page | Largest paint | Layout shift | Main thread blocked | Script | Everything |
|---|---|---|---|---|---|
| Home | 0.8 s | 0.041 | 120 ms | 191 KB | 297 KB |
| Power | 0.9 s | 0.010 | 90 ms | 194 KB | 317 KB |
| Hierarchy | 0.9 s | 0.006 | 80 ms | 194 KB | 330 KB |
| Courts | 0.9 s | 0.002 | 120 ms | 191 KB | 291 KB |
| Administration | 0.9 s | 0.002 | 40 ms | 180 KB | 278 KB |
| Your area | 0.8 s | 0.001 | 70 ms | 183 KB | 264 KB |
| Constitution | 0.9 s | 0.003 | 70 ms | 184 KB | 281 KB |
| Acts | 1.1 s | 0.002 | 140 ms | 180 KB | 305 KB |
| Elections | 0.9 s | 0.002 | 120 ms | 184 KB | 314 KB |
| Guides | 0.8 s | 0.002 | 40 ms | 180 KB | 263 KB |
| One guide | 0.8 s | 0.002 | 40 ms | 182 KB | 273 KB |
| Person | 0.9 s | 0.012 | 40 ms | 183 KB | 279 KB |
| Office | 0.9 s | 0.003 | 80 ms | 183 KB | 274 KB |
| Place | 0.8 s | 0.001 | 150 ms | 183 KB | 274 KB |
| Group | 0.9 s | 0.039 | 60 ms | 180 KB | 273 KB |
| Coverage | 0.9 s | 0.003 | 100 ms | 183 KB | 272 KB |
| Privacy | 0.8 s | 0.011 | 40 ms | 180 KB | 263 KB |
| Photo credits | 0.9 s | 0.001 | 40 ms | 180 KB | 274 KB |

Elections had grown past the limit (2.9 to 3.1 s in five of five loads, 200 to 240 ms blocked). It has 5,600 elements, and they were swapped in after a loading placeholder. It has no placeholder now.

## 9. Order of work

Each phase ships on its own, with its own plan.

1. **Repairs on today's app:** account button on phones, `loading.tsx`, caching, removal of the dead GPS search, seat totals, font import.
2. **Foundation:** tokens, both scenes, fonts, theme switch, components, new navigation and sign-in page.
3. **Home and Power:** including the checked links file and the Neo4j correction.
4. **Your area, Constitution, Elections.**
5. **Guides, courts, administration, remaining pages, admin restyle,** then removal of old pages, classes, tokens and libraries.

## 10. Checks before each phase ships

- Unit tests for link data, seat totals and theme choice.
- Playwright: the journey in 4.3, and admin sign-in, on phone and desktop, in both themes.
- No serious accessibility findings. The board works by keyboard, and a screen reader hears each card's links as text.
- Section 8 limits met on the pages that phase touched.
- Screenshots at 390, 768 and 1440 px reviewed for overflow, then an Unslop pass.
- After Home and Power ship: five people try goal 2 (owner to find them; it does not block phase 4).

## 11. Left to the builder

Exact spacing and type scale, icon choice, image format for the scenes, line routing on the board, file layout inside `components/`, and the caching method.
