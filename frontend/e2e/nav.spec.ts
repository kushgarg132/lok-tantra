import { expect, test } from "@playwright/test";

test.beforeEach(({ page }) => page.route("**/api/auth/me", (r) => r.fulfill({ json: { user: null } })));

test.describe("320 px phone", () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test("the five places fit", async ({ page }) => {
    await page.goto("/elections");
    const links = page.getByRole("navigation", { name: "Primary" }).getByRole("link"); // roles skip the hidden desktop bar
    await expect(links).toHaveText(["Home", "Power", "Your area", "Constitution", "Elections"]);
    for (const link of await links.all()) {
      const box = (await link.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(await link.evaluate((e) => e.scrollWidth <= e.clientWidth), "label not cut").toBe(true);
    }
    expect(await page.evaluate(() => innerWidth)).toBe(320);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  });
});

test("search opens Ask, and closing it returns focus", async ({ page }) => {
  await page.goto("/terms");
  await page.waitForLoadState("networkidle"); // hydrated
  const search = page.getByRole("button", { name: /^Search/ });
  await search.click();
  await expect(page.getByRole("dialog").getByRole("textbox"), "ready to type").toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(search).toBeFocused();
});

test("the current place is marked", async ({ page }) => {
  await page.goto("/elections");
  const current = page.getByRole("navigation", { name: "Primary" }).locator("[aria-current=page]:visible");
  await expect(current).toHaveText(["Elections"]);
});

test("the footer is clear of the bottom bar", async ({ page, isMobile }) => {
  test.skip(!isMobile, "the bottom bar is phone-only");
  await page.goto("/terms");
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const last = (await page.getByRole("contentinfo").getByText("Dark").boundingBox())!;
  const bar = (await page.getByRole("navigation", { name: "Primary" }).boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(bar.y);
});

test("sign-in page: no second Sign in link that would drop where the person came from", async ({ page }) => {
  await page.goto("/auth/signin?callbackUrl=/admin/updates");
  await page.waitForLoadState("networkidle"); // the session is known, so the link would be there by now
  await expect(page.getByRole("banner").getByRole("link", { name: "Sign in" })).toHaveCount(0);
});
