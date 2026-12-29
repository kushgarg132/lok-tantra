# Redesign Phase 2: Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the whole app the Refract (light) and Dusk (dark) look, a theme that follows the device, a floating glass navigation and a new sign-in page, without making any page heavier.

**Architecture:** One Astryx theme file holds every colour as a `[light, dark]` pair. Its built CSS loads on every page and feeds the Tailwind names that pages already use, so old pages change colour without edits. Astryx's own components load only when a person opens something (account menu, dialogs).

**Tech Stack:** Next.js 16.5 (App Router), React 19.3, Tailwind 4, Astryx 0.7.36 (`core`, `cli`), StyleX 0.19.2, Vitest (node environment, `react-dom/server`), Playwright with axe, Lighthouse CI.

**Spec:** `docs/superpowers/specs/2026-12-29-refract-dusk-redesign-design.md` (sections 4.2, 7, 8 and 10). Design reference: `docs/superpowers/specs/assets/refract-dusk/comp.html` and the four rendered scenes beside it.

## What was measured before writing this

A throwaway build on 2026-12-29 answered the open questions in spec 7.4. Sizes are compressed.

| Question | Result |
|---|---|
| Do fonts and card radius switch per theme through CSS variables? | Yes, under `html[data-theme="dark"]`, and only the active theme's fonts download. |
| Does Astryx sit beside Tailwind and the old pages? | Yes, with the layer order in Task 1. No console errors. |
| Home's script today, with a limit of 200 KB | 181 KB, so 19 KB is free |
| Cost of an Astryx component in the first load | `Button` 56 KB, `TextInput` 89 KB, `DropdownMenu` 135 KB, `Dialog` 42 KB, the `<Theme>` wrapper 36 KB (they share some code) |
| Home with `<Theme>`, `Button` and `TextInput` | 293 KB, over the limit |
| Home with Astryx tokens only, components loaded on use | 181 KB. Fonts fall from 337 to about 40 KB. |

So the 200 KB limit and "Astryx for every button and field" cannot both hold. This plan keeps the limit:

- **Tokens everywhere.** Every colour and font comes from the Astryx theme file.
- **Astryx components on use.** They load when a menu or dialog opens. Admin may use them freely in phase 5.
- **Buttons and fields stay our own small wrappers**, drawn with the same tokens.

`<Theme mode="system">` also removes `data-theme` from `<html>`, which would break the per-theme fonts. The components work without the wrapper, so it is not used.

## Global Constraints

- Script on first load: at most 204,800 bytes on Home, Your area, Elections and sign-in. Constitution (240 KB) and Power (321 KB) must not grow; phases 4 and 3 bring them down.
- `@astryxdesign/core` 0.7.36, `@stylexjs/stylex` 0.19.2, `@astryxdesign/cli` 0.7.36 (dev), pinned exactly.
- Colours, radii and type are the values in spec 7.1. Layout is the same in both themes.
- At most three blurred surfaces on screen. Text on glass is at least 4.5:1 against the lightest and darkest part of the scene.
- Movement is 150 to 320 ms on `transform` and `opacity` only, and instant under `prefers-reduced-motion`.
- No emoji as icons, no tracked capitals, no coloured badges above headings.
- Visible text goes in `frontend/messages/en.json` and is read with `t()`. Tap targets are at least 44 px.
- Routes do not change. `/power`, redirects and the new Home layout belong to phase 3.
- Pages that still use `slate`, `saffron`, `card` or `badge` classes must stay readable in both themes. They are restyled in phases 3 to 5.
- Role checks, `safeCallback` and `afterSignIn` do not change.
- Work on a branch in its own worktree of this repo. Commit subjects end with `[skip ci]`.

## Review Focus

1. A returning visitor has the old `theme` value "light" saved and a dark device: they get Dusk (Task 2).
2. Storage is blocked (private window): the page still loads in the device theme and the switch works for that visit (Task 2).
3. A light device with no choice made: the Power canvas is light. Today `canvasTheme("system")` returns "dark" (Task 2).
4. A 320 px phone: the five places fit in the bottom bar with no sideways scroll (Task 4).
5. The browser cannot blur, or the person asked for less transparency or more contrast: navigation is solid and readable (Task 3).

---

### Task 1: Theme file, fonts and tokens

**Files:**
- Create: `frontend/theme/loktantra.ts`, and its generated `loktantra.css`, `.js`, `.d.ts`, `.css.d.ts` (committed)
- Modify: `frontend/package.json`, `package-lock.json`, `frontend/src/app/globals.css`, `frontend/src/app/layout.tsx`, `frontend/src/components/ui/focus.ts`, `Button.tsx`, `Chip.tsx`
- Test: `frontend/theme/__tests__/theme.test.ts` (add `theme/**/*.test.ts` to `include` in `vitest.config.ts`)

**Interfaces:**
- Produces: npm script `theme:build`; Tailwind names `bg`, `surface`, `ink`, `ink-muted`, `line`, `line-soft`, `chip`, `accent`, `accent-ink`, `cite` (same names, new values) and new `signal`; CSS variables `--lt-font-display`, `--lt-font-body`, `--lt-radius-card`; fonts `font-display`, `font-body`.

- [x] **Step 1: Install and add the script**

```bash
npm i -E -w frontend @astryxdesign/core@0.7.36 @stylexjs/stylex@0.19.2 && npm i -DE -w frontend @astryxdesign/cli@0.7.36
```

`"theme:build": "astryx theme build theme/loktantra.ts"`. Do not run `astryx init`: it rewrites `AGENTS.md`.

- [x] **Step 2: Write the failing tests**

```ts
const globals = readFileSync("src/app/globals.css", "utf8");
it("the committed CSS is built from the current source", () => {
  execFileSync("npx", ["astryx", "theme", "build", "theme/loktantra.ts", "--check"]);   // exits 1 when stale
});
it("holds the spec's pairs", () => {
  expect(theme.tokens["--color-background-body"]).toEqual(["oklch(98.2% .006 95)", "oklch(19% .02 268)"]);
  expect(theme.tokens["--color-text-primary"]).toEqual(["oklch(23% .035 245)", "oklch(96% .006 75)"]);
  expect(theme.tokens["--color-text-secondary"]).toEqual(["oklch(38% .035 245)", "oklch(84% .012 262)"]);
  expect(theme.tokens["--color-accent"]).toEqual(["oklch(46% .12 236)", "oklch(80% .10 274)"]);
});
it("one source of colour: globals.css has no .dark overrides of our tokens", () => expect(globals).not.toMatch(/\.dark\s*\{[^}]*--color-/));
```

- [x] **Step 3: Run** `npm test -w frontend -- theme`. Expected: FAIL, `theme/loktantra.ts` not found.

- [x] **Step 4: Write `theme/loktantra.ts`** with `defineTheme({ name: "loktantra", … })`

Body family `var(--lt-font-body)`, heading family `var(--lt-font-display)` at weight 500, scale base 16 and ratio 1.2. Besides the four pairs above:

| Token | Light | Dark |
|---|---|---|
| `--color-on-accent` | `oklch(99% 0 0)` | `oklch(19% .035 274)` |
| `--color-background-surface`, `-card`, `-popover` | `oklch(99.6% .004 220)` | `oklch(26% .025 268)` |
| `--color-background-muted` | `oklch(95.5% .01 95)` | `oklch(30% .025 268)` |
| `--color-border` | `oklch(40% .04 240 / .16)` | `oklch(100% 0 0 / .13)` |
| `--color-border-emphasized`, `-control` | `oklch(55% .03 240)` | `oklch(62% .02 268)` |
| `--color-text-accent`, `--color-icon-accent` | as accent | as accent |
| `--size-element-md` | `44px` | `44px` |

Components: `button` radius `9999px`; `dialog` radius `var(--lt-radius-card)`; `dropdown-menu-item` and `dropdown-menu-radio` minimum height `44px` (the default is 36). Then run `npm run theme:build -w frontend`.

- [x] **Step 5: Wire `globals.css`**

```css
@layer reset, theme, base, astryx-base, astryx-theme, components, utilities;
@import 'tailwindcss';
@import '../../theme/loktantra.css';

:root { --lt-font-display: var(--font-funnel-display), var(--font-noto-sans-deva); --lt-font-body: var(--font-funnel-sans), var(--font-noto-sans-deva); --lt-radius-card: 22px; }
html[data-theme="dark"] { --lt-font-display: var(--font-madefor-display), var(--font-noto-sans-deva); --lt-font-body: var(--font-madefor-text), var(--font-noto-sans-deva); --lt-radius-card: 18px; }
.dark { color-scheme: dark; }
```

Do not import `astryx.css` here: Task 5 loads it with the first component.

Map the old names in `@theme inline`: `bg` to `--color-background-body`, `surface` to `-surface`, `ink` to `--color-text-primary`, `ink-muted` to `-secondary`, `line` and `line-soft` to `--color-border`, `chip` to `--color-background-muted`, `accent-ink` to `--color-on-accent`, `cite` to `--color-accent`, `signal` to `light-dark(oklch(50% .13 45), oklch(84% .10 62))`. `--color-accent` has the same name in both systems, so leave it in plain `@theme` with the light value; the Astryx layer wins. Delete the `--color-*` lines in `.dark`. `--radius-card` becomes `var(--lt-radius-card)`, `--radius-chip` `9999px`, `--dur-move` `320ms`. The body uses `bg-bg text-ink font-body`.

- [x] **Step 6: Fonts and wrappers**

In `layout.tsx`, replace the four fonts with Funnel Display, Funnel Sans, Wix Madefor Display and Wix Madefor Text (latin), and Noto Sans Devanagari (400 and 600), all with `display: "swap"` and `preload: false`, so the browser fetches only what the page uses. Set `data-astryx-theme="loktantra"` on `<html>`.

`labelCaps` keeps its name for its 25 users and becomes `"text-sm font-semibold"`. `Button` and `Chip` use pill corners. Props do not change.

- [x] **Step 7: Verify.** `npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend`. Expected: all pass.

- [x] **Step 8: Commit** `feat(ui): Refract and Dusk tokens from one Astryx theme file [skip ci]`

### Task 2: A theme that follows the device

**Files:**
- Create: `frontend/src/lib/theme.ts`, `frontend/src/components/shell/ThemeChoice.tsx`
- Modify: `frontend/src/components/providers/ThemeProvider.tsx`, `frontend/src/app/layout.tsx`, `frontend/src/components/shell/SiteFooter.tsx`, `frontend/src/components/power-explorer/{PowerExplorer,PowerExplorerGraph,GraphSkeleton}.tsx`, `frontend/src/app/dev/ui/page.tsx`, `frontend/messages/en.json`
- Test: `frontend/src/lib/__tests__/theme.test.ts`, `frontend/e2e/theme.spec.ts`

**Interfaces:**
- Produces: `type ThemeSetting = "system" | "light" | "dark"`; `THEME_KEY = "lt-theme"`; `readTheme(stored: string | null): ThemeSetting`; `resolveTheme(s: ThemeSetting, deviceDark: boolean): "light" | "dark"`; `THEME_SCRIPT: string`. `useTheme()` keeps `{ theme, setTheme, resolvedTheme }`. `<ThemeChoice />` is a labelled group of three native radios.

- [x] **Step 1: Write the failing unit tests**

```ts
it.each([[null, "system"], ["dark", "dark"], ["light", "light"], ["purple", "system"]])("reads %s as %s", (v, want) => expect(readTheme(v)).toBe(want));
it("follows the device only on system", () => {
  expect([resolveTheme("system", true), resolveTheme("system", false), resolveTheme("light", true)]).toEqual(["dark", "light", "light"]);
});
// Runs the real script against stubs of localStorage, matchMedia and document.
it.each([
  [{ theme: "light" }, true, "dark"],        // the old key is ignored
  [{ "lt-theme": "light" }, true, "light"],
  ["blocked", true, "dark"],                 // getItem throws
  [{}, false, "light"],
])("inline script: %j, device dark %s, gives %s", (store, deviceDark, want) => expect(runScript(THEME_SCRIPT, store, deviceDark)).toEqual({ dataTheme: want, darkClass: want === "dark" }));
```

- [x] **Step 2: Write the failing browser test** in `e2e/theme.spec.ts`

```ts
for (const device of ["light", "dark"] as const) test(`no choice, ${device} device: right theme before any app code, right fonts`, async ({ page }) => {
  await page.emulateMedia({ colorScheme: device });
  const fonts: string[] = []; page.on("response", (r) => r.request().resourceType() === "font" && fonts.push(r.url()));
  await page.route("**/_next/static/**/*.js", (r) => r.abort());       // only the inline script runs
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", device);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector("h1")!).fontFamily)).toContain(device === "dark" ? "Wix Madefor" : "Funnel");
  expect(fonts.length).toBeLessThanOrEqual(2);
});
test("a choice in the footer survives a reload; System follows the device again", …);   // dark device: Light, reload, data-theme=light; System, data-theme=dark
test("Hindi text uses Noto Sans Devanagari in both themes", …);   // set h1 to "भारत के प्रधानमंत्री", wait for document.fonts, expect that family to be loaded
test("Power canvas is light on a light device with no choice", …);   // its background is CANVAS_BG.light
```

- [x] **Step 3: Run both.** Expected: FAIL, module not found; `data-theme` missing.

- [x] **Step 4: Implement.** `THEME_SCRIPT` goes in a `<script>` as the first child of `<body>`. It sets `document.documentElement.dataset.theme` and the `dark` class (old pages use `dark:`), with storage access in `try/catch`. `ThemeProvider` starts from `"system"`, reads the key after mount, writes it only inside `setTheme`, and sets the same two attributes. A failed read or write is caught, and the choice then lasts for the visit. The three Power files pass `resolvedTheme` to `canvasTheme`. `ThemeChoice` goes in the footer for everyone, with `theme.label` "Theme", `theme.system` "System", `theme.light` "Light", `theme.dark` "Dark". `/dev/ui` drops its nested `.dark` copy and shows `ThemeChoice` instead.

- [x] **Step 5: Run both again.** Expected: PASS on phone and desktop.

- [x] **Step 6: Commit** `feat(theme): follow the device, no flash, choice in the footer [skip ci]`

### Task 3: Glass and the two scenes

**Files:**
- Create: `frontend/public/scene-{light,dark}-{wide,phone}.webp` (copied from `docs/superpowers/specs/assets/refract-dusk/`), `frontend/src/components/shell/Scene.tsx`
- Modify: `frontend/src/app/globals.css`, `frontend/src/components/shell/AppShell.tsx`, `frontend/src/components/answer/AskHome.tsx`
- Test: `frontend/theme/__tests__/contrast.test.ts`, `frontend/e2e/glass.spec.ts`

**Interfaces:**
- Produces: utilities `glass`, `glass-liquid` (added to `glass`), `surface-clear`, `surface-solid`; `<Scene />`; `hasScene(pathname: string): boolean`.

- [x] **Step 1: Write the failing contrast test**

Read each scene with `sharp` (add it to the frontend dev dependencies at the backend's version), find its lightest and darkest pixel by luminance, lay the veil and then the surface over it, and assert:

```ts
for (const mode of ["light", "dark"] as const) for (const size of ["wide", "phone"] as const) {
  it(`${mode} ${size}: under 40 KB`, () => expect(statSync(scene(mode, size)).size).toBeLessThan(40 * 1024));
  for (const text of ["ink", "ink-muted", "accent"]) it(`${mode} ${size}: ${text} on glass`, () => expect(worst(mode, size, text, "glass")).toBeGreaterThanOrEqual(4.5));
  it(`${mode} ${size}: headline ink straight on the scene`, () => expect(worst(mode, size, "ink", "none")).toBeGreaterThanOrEqual(4.5));
}
```

`worst` reads the values from `globals.css` and `theme/loktantra.css`, so changing a colour re-runs the check on the real numbers.

- [x] **Step 2: Write the failing browser test**

```ts
test("no more than three blurred surfaces", …);  // Home and /elections: count elements whose computed backdrop-filter is not "none"
test("solid when asked", …);  // CDP Emulation.setEmulatedMedia, once with prefers-reduced-transparency: reduce, once with prefers-contrast: more: count is 0 and the nav background alpha is 1
test("scene on Home, Power and sign-in only", …);  // /elections has none
```

- [x] **Step 3: Run.** Expected: FAIL, files and utilities missing.

- [x] **Step 4: Implement in `globals.css`**

| | Light | Dark |
|---|---|---|
| Glass | `oklch(100% 0 0 / .58)`, blur 16px, saturate 1.5 | `oklch(24% .025 268 / .64)`, blur 22px, saturate 1.5 |
| Clear and Solid | `oklch(100% 0 0 / .84)` and `--color-background-card` | `oklch(24% .022 268 / .86)` and `--color-background-card` |
| Edge and cast shadows | `--edge`, `--cast` from `comp.html` | the same names under `[data-d=dusk]` |
| Veil over the scene | none | ground colour at `.30` |

Dark glass is `.64`, not the comp's `.56`: at `.56` the accent is 4.24:1 over the brightest part of the sky. Without the veil, headline ink there is 2.82:1. Second ink and accent never sit straight on a scene; use a surface or full ink.

- The base state is solid. Blur is added inside `@supports (backdrop-filter: blur(1px))`, and taken away again under `prefers-reduced-transparency: reduce` and `prefers-contrast: more`.
- `glass-liquid` uses the comp's `#lens` filter (`url(#lens) blur(3px) saturate(1.5)`), only when `Scene` finds a Chromium browser with a fine pointer and sets `data-liquid` on `<html>`.
- No page uses the old `glass` and `glass-strong` utilities: replace the first and delete the second. `card` and `card-interactive` have users, so they stay and move to our tokens.
- `Scene` is a fixed, `aria-hidden`, `-z-10` element. CSS chooses the image per theme and per width (phone below 768 px), so only one file downloads. `hasScene` is true for `/`, `/a/*`, `/power-explorer` and `/auth/signin`.
- `AskHome`: the form becomes one glass pill, suggestions `surface-solid`, and the lead uses `text-ink`. Its layout waits for phase 3.

- [x] **Step 5: Run again.** Expected: PASS.

- [x] **Step 6: Commit** `feat(ui): glass surfaces and the two scenes [skip ci]`

### Task 4: Floating navigation

**Files:**
- Modify: `frontend/src/components/shell/{TopNav,BottomNav,AppShell,SiteFooter}.tsx`, `hubs.ts`, `frontend/src/components/auth/UserMenu.tsx`, `frontend/src/components/power-explorer/PowerExplorer.tsx`, `frontend/messages/en.json`
- Delete: `frontend/src/components/shell/AskBar.tsx`
- Test: `frontend/e2e/nav.spec.ts`; update `frontend/e2e/account.spec.ts`

**Interfaces:**
- Consumes: `glass`, `glass-liquid` (Task 3).
- Produces: hub order Home, Power, Your area, Constitution, Elections, with today's `href`s; keys `nav.home` "Home", `nav.me` "Your area" (`nav.ask` goes).

- [x] **Step 1: Write the failing tests**

```ts
test.describe("320 px phone", () => {
  test.use({ viewport: { width: 320, height: 640 } });
  test("five places fit", async ({ page }) => {
    await page.goto("/elections");
    const links = page.getByRole("navigation", { name: "Primary" }).getByRole("link");
    await expect(links.filter({ visible: true })).toHaveText(["Home", "Power", "Your area", "Constitution", "Elections"]);
    for (const b of await links.filter({ visible: true }).all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  });
});
test("search opens Ask, and closing it returns focus", …);   // button "Search" on both sizes; Escape; button focused
test("the current place is marked", …);                      // /elections: one visible link with aria-current=page
test("the footer's last link is not covered", …);            // scrolled to the end, its box ends above the bottom bar
```

In `account.spec.ts`, the date-slider test at 839, 667 and 600 px compares the slider with the bottom navigation instead of the Ask bar. Keep its 375 px width check.

- [x] **Step 2: Run.** Expected: FAIL on the names and the missing phone search button.

- [x] **Step 3: Implement**

- **Top bar:** sticky, 12 px from the top, pill shaped, `glass glass-liquid`, at most 1200 px wide with 16 px side margins. It holds the name, the five places (from 768 px), search and the account button. On phones search is a 44 px icon button (`Search` from `lucide-react`) labelled "Search"; from 1024 px it shows "Ctrl K". The theme button goes: the choice is in the footer and the account menu.
- **Bottom bar (below 768 px):** a fixed pill 10 px from the edges plus the safe area, `glass`, text of 12 to 13 px.
- **Current place, both bars:** ink background with ground-coloured text.
- **Space:** the footer keeps `calc(5.5rem + env(safe-area-inset-bottom))` clear on phones. The Power canvas height is recalculated, because the Ask bar is gone and the bars float; the three slider tests decide the number.
- **On `/auth/signin`** the "Sign in" link is not shown. Today it drops the `callbackUrl` the person arrived with.

- [x] **Step 4: Run** `npm run e2e -w frontend -- nav account a11y`. Expected: PASS.

- [x] **Step 5: Commit** `feat(shell): floating navigation, search in the top bar, no second Ask bar [skip ci]`

### Task 5: Account menu and dialog on Astryx

**Files:**
- Create: `frontend/src/components/auth/AccountMenu.tsx`
- Modify: `frontend/src/components/auth/UserMenu.tsx`, `frontend/src/components/ui/Dialog.tsx`, `frontend/src/app/dev/ui/page.tsx`, `frontend/package.json`
- Delete: `frontend/src/components/ui/{Tabs,Tooltip}.tsx` (only `/dev/ui` uses them), `@radix-ui/react-tabs`, `@radix-ui/react-tooltip`
- Test: `frontend/src/components/__tests__/astryx-lazy.test.ts`; update `frontend/e2e/account.spec.ts`

**Interfaces:**
- Consumes: `useTheme()` (Task 2).
- Produces: `AccountMenu({ user, onSignOut }: { user: AuthUser; onSignOut: () => Promise<void> })`, default export, with `AuthUser` the type `useAuth()` returns; `Dialog({ open, onOpenChange, title, description?, children })`, without `trigger`.

- [x] **Step 1: Write the failing tests**

`astryx-lazy.test.ts` keeps the first load small:

```ts
const LAZY = ["components/auth/AccountMenu", "components/ui/Dialog"];
it("only the lazy files import Astryx", () => expect(filesMatching(/from "@astryxdesign\/core|import "@astryxdesign\/core/)).toEqual(LAZY));
it("they are reached through dynamic() only", () => {
  // Static importers allowed: CommandDialog, itself loaded with dynamic(), and app/dev/ui, which is not served in production.
  expect(staticImportersOf(LAZY)).toEqual(["app/dev/ui/page", "components/shell/CommandDialog"]);
  expect(staticImportersOf(["components/shell/CommandDialog"])).toEqual([]);
});
```

In `account.spec.ts` the entries become `menuitem`s, and one test is added:

```ts
test("theme from the account menu", async ({ page }) => {   // signed in as USER
  await page.getByRole("button", { name: "User menu" }).click();
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
```

- [x] **Step 2: Run.** Expected: FAIL, files missing and roles not found.

- [x] **Step 3: Implement**

- `UserMenu` keeps its loading placeholder and `SignInLink`, and loads `AccountMenu` with `dynamic(…, { ssr: false })` only for a signed-in person, using the same placeholder.
- `AccountMenu`: `DropdownMenu` with `renderTrigger` (44 px round button, initials, label "User menu"), `alignment="end"`, and `header` with name and email. Its children are the two admin links for `ADMIN`, a `DropdownMenuRadioGroup` for the theme, a divider and "Sign out". The coloured role badge goes. Wrap it in `LinkProvider component={NextLink}` from `@astryxdesign/core/Link`, so links do not reload the page.
- `Dialog`: Astryx `Dialog` with `DialogHeader title subtitle onOpenChange`. Both files import `@astryxdesign/core/astryx.css` themselves.
- `ReportError` and `SearchOverlay` keep `@radix-ui/react-dialog`, and the answer card keeps its hover card, until phases 3 and 4 rebuild them.

- [x] **Step 4: Run** `npm test -w frontend && npm run e2e -w frontend -- account a11y nav`. Expected: PASS, including Ctrl K, Escape and focus return.

- [x] **Step 5: Commit** `feat(ui): account menu and dialog on Astryx, loaded on use [skip ci]`

### Task 6: Sign-in page

**Files:**
- Modify: `frontend/src/app/auth/signin/{page,SignInForm}.tsx`, `frontend/messages/en.json`
- Test: `frontend/e2e/signin.spec.ts`

**Interfaces:**
- Consumes: `Button`, `Input`, `glass`, `useTheme()`. `postJson`, `finish` and the three handlers stay as they are.

- [x] **Step 1: Write the failing tests**, for each theme, with `/api/auth/*` answered by the test

```ts
test("admin signs in and lands in the console", …);        // login 200, me = ADMIN; assert the URL sent to is /admin
test("callbackUrl still wins", …);                         // ?callbackUrl=/admin/updates
test("a wrong password is announced and the email stays", …);  // 401: role=alert has the message, Email keeps its value
test("password managers can fill it", …);                  // email: username; password: current-password; Create account: new-password, minlength 10
test("one main landmark, no serious axe findings", …);     // today the page puts a <main> inside a <main>
```

- [x] **Step 2: Run.** Expected: FAIL on autocomplete, the alert role and the second `<main>`.

- [x] **Step 3: Implement.** One centred glass panel at most 420 px wide on the scene: heading "Sign in", the fields, a full-width button, the Google button, then the switch "New here? Create an account" (and back). Everything uses `t()`. The scales emoji, the tagline and the slate and orange classes go. Google's button is `outline` in light and `filled_black` in dark, is drawn again when the theme changes, and is as wide as the panel up to 320 px. The Suspense fallback is the empty panel at the same size, so nothing jumps.

- [x] **Step 4: Run again.** Expected: PASS on phone and desktop, both themes.

- [x] **Step 5: Commit** `feat(auth): new sign-in page [skip ci]`

### Task 7: Limits, review and release

**Files:**
- Modify: `frontend/lighthouserc.json`, `frontend/e2e/aman.spec.ts-snapshots/*`, `docs/deployment.md`, the spec (measured sizes in section 8)

- [x] **Step 1: Widen the Lighthouse check** to `/`, `/power-explorer`, `/representatives`, `/constitution` and `/elections`, with `assertMatrix`: largest paint 2,500 ms, layout shift 0.1 and 600,000 bytes in total everywhere. Script is 204,800 bytes, except Constitution at 250,000 and Power at 335,000: they are over the limit today and must not grow. Power loads 153 KB of photos today, so it may miss the total or the largest paint. If it does and is no worse than `main`, set its limit to the measured value and note it for phase 3.

- [x] **Step 2: Run everything.** `npm test`, `npm run typecheck`, `npm run lint -w frontend`, `npm run check:boundaries -w frontend`, `npm run build -w frontend`, then the full e2e run and `npm run lhci -w frontend`. Expected: all pass, apart from the outdated `answer-card.png`. Look at the new picture, then record it again with `--update-snapshots`; the full run then passes.

- [x] **Step 3: Look at it.** Screenshots at 390, 768 and 1440 px in both themes of `/`, an answer page, `/power-explorer`, `/representatives`, `/constitution`, `/elections`, `/learn`, `/terms`, `/auth/signin` and `/admin`. Look for overflow, unreadable old cards, and anything hidden by the floating bars. Then run the Unslop audit on Home and sign-in, and fix spacing, colour, type, layout and copy in that order.

- [x] **Step 4: Write it down.** Measured sizes in spec section 8; `npm run theme:build` and "edit the theme file, not the pages" in `docs/deployment.md`. Commit `docs: phase 2 sizes and theme build [skip ci]`.

- [x] **Step 5: Release.** Review the whole branch, merge to `main` and push. Vercel builds the frontend; the backend does not change. Then check the live site on a phone size and a desktop size: theme follows the device, sign-in works, CDN answers `HIT` as in `docs/deployment.md`.

## Not in this phase

- `/power`, the new Home cards, the Power board and page transitions (View Transitions): phase 3.
- Replacing the draggable `Sheet`, the hover card and the Power search dialog: phase 3, with the screens that use them.
- Restyling pages built on `slate` and `saffron` classes: phases 3 to 5. Until then they get new fonts, ground and accent, with their old cards.
