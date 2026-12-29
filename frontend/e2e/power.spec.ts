import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Needs e2e/power-seed.sql in the backend's database.
const card = (page: Page, id: string) => page.locator(`[data-office="${id}"]`);
const panel = (page: Page) => page.getByRole("dialog", { name: "Election Commission" });
async function open(page: Page, path = "/power") {
  await page.goto(path);
  await page.waitForLoadState("networkidle"); // hydrated
}
async function expectNoSevere(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme });

    test("tap Election Commission: President is labelled, UPSC is dim, panel gives removal and Article", async ({ page }) => {
      await open(page);
      await card(page, "eci").click();
      await expect(card(page, "eci")).toHaveAttribute("aria-pressed", "true");
      await expect(card(page, "president")).toContainText("Appointed by");
      await expect(card(page, "upsc")).toHaveAttribute("data-dim", "");
      await expect(panel(page)).toContainText("How they can be removed");
      await expect(panel(page).getByRole("link", { name: "Article 324(2)" })).toBeVisible();
      await expect(page).toHaveURL(/\/power\?office=eci$/);
      await expect(card(page, "eci")).toBeInViewport();
    });

    test("axe finds nothing serious, closed and open", async ({ page }) => {
      await open(page);
      await expectNoSevere(page);
      await card(page, "eci").click();
      await expect(panel(page)).toContainText("How long they serve");
      await page.waitForTimeout(400); // the fade has ended
      await expectNoSevere(page);
    });
  });
}

test("tap again and Escape both clear; focus is back on the card", async ({ page }) => {
  await open(page);
  await card(page, "eci").click();
  await expect(panel(page)).toBeVisible();
  await card(page, "eci").click();
  await expect(panel(page)).toBeHidden();
  await expect(card(page, "eci")).toBeFocused();
  await card(page, "eci").click();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(card(page, "eci")).toBeFocused();
  await expect(page).toHaveURL(/\/power$/);
});

test("keyboard only: Tab to a card, Enter, Tab into the panel, Escape", async ({ page }) => {
  await open(page);
  const eci = card(page, "eci");
  for (let i = 0; i < 40 && !(await eci.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(eci).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(panel(page).getByRole("button", { name: "Close Election Commission" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(eci).toBeFocused();
});

test("slider to 2015 changes the President, moves no card, writes ?on=, sends no request", async ({ page }) => {
  await open(page);
  const boxes = () => page.locator("[data-office]").evaluateAll((els) => els.map((e) => [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight].join()));
  const before = await boxes();
  await expect(card(page, "president")).toContainText("Droupadi Murmu");
  const requests: string[] = [];
  page.on("request", (r) => { if (!/\/(guides|terms|privacy|takedown|photo-credits)\?/.test(r.url())) requests.push(r.url()); }); // the footer links prefetch when they scroll into view
  const slider = page.getByRole("slider", { name: "Date" });
  await slider.focus();
  for (let i = 0; i < 60 && !/201[45]/.test((await slider.getAttribute("aria-valuetext"))!); i++) await page.keyboard.press("ArrowLeft");
  await expect(card(page, "president")).toContainText("Pranab Mukherjee");
  await expect(card(page, "cag")).toContainText("No holder on our record");
  await expect(page).toHaveURL(/\/power\?on=201[45]-\d\d-\d\d$/);
  expect(await boxes()).toEqual(before);
  expect(requests).toEqual([]);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(card(page, "president")).toContainText("Droupadi Murmu");
  await expect(page).toHaveURL(/\/power$/);
});

test("search 'murmu' selects President; a search with no match says so", async ({ page }) => {
  await open(page);
  const box = page.getByRole("searchbox", { name: "Find an office or a person" });
  await box.fill("zzz");
  await expect(page.getByText('No office or holder matches "zzz".')).toBeVisible();
  await box.fill("murmu");
  await box.press("Enter");
  await expect(card(page, "president")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("dialog", { name: "President" })).toContainText("Since 25 July 2022");
});

test("a shared link works before script runs", async ({ browser }) => {
  const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  await page.goto("/power?office=eci&on=2015-01-01");
  await expect(card(page, "president")).toContainText("Pranab Mukherjee");
  await expect(panel(page)).toContainText("Article 324(2)");
});

test("/power?office=nonsense&on=2031-02-30 opens on today with the notice", async ({ page }) => {
  await open(page, "/power?office=nonsense&on=2031-02-30");
  await expect(page.getByText("We do not have that office on the board.")).toBeVisible();
  await expect(card(page, "president")).toContainText("Droupadi Murmu");
});

for (const start of ["/power?office=pm", "/power"]) {
  test(`Power in the navigation starts the board again, from ${start}`, async ({ page, isMobile }) => {
    test.skip(isMobile, "the open panel covers the bottom bar on a phone");
    await open(page, start);
    if (start === "/power") await page.locator('[data-office="pm"]').click();
    await expect(page.locator('[data-office="pm"]')).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("link", { name: "Power", exact: true }).first().click();
    await expect(page.locator('[aria-pressed="true"][data-office]')).toHaveCount(0);
    await expect(page).toHaveURL(/\/power$/);
  });
}

test("closing the panel of a shared link leaves focus on its card", async ({ page }) => {
  await open(page, "/power?office=eci");
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-office="eci"]')).toBeFocused();
});

test("no sideways scroll at 390, 768 and 1440", async ({ page }) => {
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/power?office=president"); // no wait for a quiet network: `next start` leaves prefetches open on a second load
    await expect(page.getByRole("dialog", { name: "President" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width}`).toBe(0);
  }
});

test("reduced motion: selection has no transition", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await card(page, "eci").click();
  for (const el of [card(page, "eci"), panel(page)]) expect(await el.evaluate((e) => getComputedStyle(e).transitionDuration)).toMatch(/^0s(, 0s)*$/);
});

test("an old Power Explorer link keeps its office and date", async ({ page, request }) => {
  const { offices } = await (await request.get("/api/views/power")).json();
  const eci = offices.find((o: { id: string }) => o.id === "eci").focusIds.at(-1);
  await open(page, `/power-explorer?focus=${eci}&on=2015-01-01`);
  await expect(page).toHaveURL(/\/power\?/);
  await expect(card(page, "eci")).toHaveAttribute("aria-pressed", "true");
  await expect(card(page, "president")).toContainText("Pranab Mukherjee");
});

test("Report an error: a dialog over the panel; Escape closes only it, and focus returns", async ({ page }) => {
  await open(page, "/power?office=president");
  const trigger = page.getByRole("button", { name: "Report an error: President" });
  await trigger.click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog.getByRole("button", { name: "Send report" })).toBeVisible();
  await expectNoSevere(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "President" })).toBeVisible();
  await expect(trigger).toBeFocused();
});

test("a citation in the search dialog opens its text where it can be read", async ({ page }) => {
  await page.route("**/api/ask", (r) => r.fulfill({ json: { status: "answered", card: {
    slug: "s", question: "q", shortAnswer: "The President appoints them.", why: "", followUps: [], block: { type: "stat", value: "1", unit: "u", label: "l" },
    citations: [{ ref: "324", label: "Art. 324", text: "The superintendence of elections", source: "Constitution of India" }],
    provenance: { asOf: "2026-12-29", sources: ["Constitution of India"], neutralityChecked: true } } } }));
  await open(page);
  await page.keyboard.press("Control+k");
  const dialog = page.locator("dialog[open]");
  await dialog.getByRole("textbox").fill("who appoints them");
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Art. 324" }).click();
  await expect(dialog.getByText("The superintendence of elections")).toBeInViewport();
});
