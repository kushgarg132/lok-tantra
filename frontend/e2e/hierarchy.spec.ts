import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Needs e2e/power-seed.sql in the backend's database.
const centre = (page: Page, name: string) => page.getByRole("heading", { level: 2, name, exact: true });
const person = (page: Page, name: string) => page.locator("[data-node]").filter({ hasText: name });
async function open(page: Page, path = "/power/hierarchy") {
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

    test("walk down to a Minister of State and back up with Back", async ({ page }) => {
      const other: string[] = [];
      page.on("request", (r) => { if (/wikimedia\.org|sansad\.in/.test(r.url())) other.push(r.url()); });
      await open(page);
      await expect(centre(page, "Droupadi Murmu")).toBeVisible();
      for (const name of ["Narendra Modi", "Amit Shah", "Nityanand Rai"]) {
        await person(page, name).click();
        await expect(centre(page, name)).toBeFocused();
        await expect(centre(page, name)).toBeInViewport();
      }
      await expect(page.locator("main")).toContainText("Same ministry");
      await expect(page.locator("main")).toContainText("Nobody below on our record");
      await expectNoSevere(page);
      for (const name of ["Amit Shah", "Narendra Modi", "Droupadi Murmu"]) {
        await page.goBack();
        await expect(centre(page, name)).toBeVisible();
      }
      await expect(page).toHaveURL(/\/power\/hierarchy$/);
      await expectNoSevere(page);
      expect(other).toEqual([]);
    });
  });
}

test("keyboard only: Tab to the Prime Minister, Enter, and the focus is on them", async ({ page }) => {
  await open(page);
  const pm = person(page, "Narendra Modi");
  for (let i = 0; i < 40 && !(await pm.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(pm).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(centre(page, "Narendra Modi")).toBeFocused();
});

test("search moves to a person; a link opens on that person; an unknown one opens at the top", async ({ page }) => {
  await open(page);
  await page.getByRole("searchbox", { name: "Find a person or a ministry" }).fill("nityanand");
  await page.keyboard.press("Enter");
  await expect(centre(page, "Nityanand Rai")).toBeFocused();
  await page.reload();
  await expect(centre(page, "Nityanand Rai")).toBeVisible();
  await page.goto("/power/hierarchy?at=nobody");
  await expect(centre(page, "Droupadi Murmu")).toBeVisible();
  await expect(page.locator("main")).toContainText("not in this chart now");
});

test("the tabs join the board and the hierarchy; Courts starts at the Chief Justice", async ({ page }) => {
  await open(page, "/power");
  await page.getByRole("link", { name: "Hierarchy" }).click();
  await expect(centre(page, "Droupadi Murmu")).toBeVisible();
  await page.getByLabel("Charts").getByRole("link", { name: "Courts" }).click();
  await expect(centre(page, "Surya Kant")).toBeVisible();
  await expect(page.locator("main")).toContainText("Appeals go to the Supreme Court");
});

test("no sideways scroll at any width, at the top and in the longest list", async ({ page }) => {
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["/power/hierarchy", "/power/hierarchy?at=pm"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 2 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${path} at ${width}`).toBeLessThanOrEqual(0);
    }
  }
});

test("reduced motion: no move between people", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await person(page, "Narendra Modi").click();
  await expect(centre(page, "Narendra Modi")).toBeFocused();
  expect(await page.evaluate(() => document.getAnimations().filter((a) => Number(a.effect?.getComputedTiming().duration) > 1).length)).toBe(0);
});
