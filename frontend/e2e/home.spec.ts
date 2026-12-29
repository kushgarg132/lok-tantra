import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Needs `npm run db:seed:all -w backend` (places, PIN codes) and e2e/power-seed.sql in the backend's database; the Ask answer is stubbed.
const pinBox = (page: Page) => page.getByRole("textbox", { name: "PIN code" });
async function open(page: Page) {
  await page.goto("/");
  await page.waitForLoadState("networkidle"); // hydrated
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme });

    test("the main journey: ask, see it in Power, back on Home a PIN opens Your area", async ({ page }) => {
      const q = "Who appoints the Chief Election Commissioner?";
      await page.route("**/api/ask", (r) => r.fulfill({ json: { status: "answered", card: {
        slug: "cec", question: q, shortAnswer: "The President appoints the Chief Election Commissioner.", why: "", followUps: [],
        block: { type: "article", ref: "Art. 324", quote: "The appointment shall be made by the President", highlight: "" }, // what the backend sends for this question
        citations: [{ ref: "324", label: "Article 324(2)", text: "The appointment shall be made by the President", source: "Constitution of India" }],
        provenance: { asOf: "2026-12-29", sources: ["Constitution of India"], neutralityChecked: true } } } }));
      await open(page);
      await expect(page.getByRole("heading", { name: "In office today" })).toBeVisible();
      await page.getByRole("textbox", { name: "Ask about Indian democracy" }).fill(q);
      await page.keyboard.press("Enter");
      await expect(page.getByRole("button", { name: "Article 324(2)" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "In office today" })).toBeHidden();
      await page.getByRole("link", { name: "See it in Power" }).click();
      await expect(page.locator('[data-office="eci"]')).toHaveAttribute("aria-pressed", "true");
      const panel = page.getByRole("dialog", { name: "Election Commission" });
      await expect(panel).toContainText("Appointed by");
      await expect(panel).toContainText("How they can be removed");
      await page.goto("/");
      await pinBox(page).fill("30 7001");
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/representatives\?pin=30\+7001$/);
      await expect(page.locator("main")).toContainText("Jalore");
    });

    test("axe finds nothing serious, and nothing scrolls sideways", async ({ page }) => {
      await open(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width}`).toBe(0);
      }
    });
  });
}

// One visit each: on a second visit the preloads come from the browser's cache, and "networkidle" never comes.
for (const [pin, says] of [["30700", "A PIN code has six digits"], ["999999", "No constituency on our record for PIN code 999999."], ["110001", "in more than one constituency"]]) {
  test(`PIN ${pin}: Your area says what it found`, async ({ page }) => {
    await open(page);
    await pinBox(page).fill(pin);
    await page.keyboard.press("Enter");
    await expect(page.locator("main")).toContainText(says);
    await expect(pinBox(page)).toHaveValue(pin);
  });
}

test("a page change cross-fades once; picking an office does not", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { fades: number };
    w.fades = 0;
    const start = document.startViewTransition?.bind(document);
    if (start) document.startViewTransition = ((o: never) => { w.fades++; return start(o); }) as never;
  });
  const fades = () => page.evaluate(() => (window as unknown as { fades: number }).fades);
  await open(page);
  expect(await fades()).toBe(0);
  await page.getByRole("link", { name: "Power", exact: true }).click();
  await expect(page.locator('[data-office="eci"]')).toBeVisible();
  await page.waitForTimeout(400);
  expect(await fades()).toBe(1);
  await page.locator('[data-office="eci"]').click();
  await expect(page.getByRole("dialog", { name: "Election Commission" })).toContainText("How long they serve");
  await page.waitForTimeout(400);
  expect(await fades()).toBe(1);
});
