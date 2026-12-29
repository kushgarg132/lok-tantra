import { expect, test, type Page } from "@playwright/test";

/** Answers /api/auth/me, so no account is needed. */
async function signedInAs(page: Page, role: string | null) {
  const user = role && { id: "u1", name: "Asha Rao", email: "asha@example.test", role };
  await page.route("**/api/auth/me", (r) => r.fulfill({ json: { user } }));
}

test("signed out: Sign in is visible and remembers the page", async ({ page }) => {
  await signedInAs(page, null);
  await page.goto("/elections");
  const link = page.getByRole("link", { name: "Sign in", exact: true });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", "/auth/signin?from=%2Felections");
});

test("admin: the menu has the console, and Escape returns focus", async ({ page }) => {
  await signedInAs(page, "ADMIN");
  await page.goto("/elections");
  const trigger = page.getByRole("button", { name: "User menu" });
  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("link", { name: "Admin console" })).toHaveAttribute("href", "/admin");
  await expect(page.getByRole("link", { name: "Review queue" })).toHaveAttribute("href", "/admin/updates");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("link", { name: "Admin console" })).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("moderator: no console link, the pages would refuse them", async ({ page }) => {
  await signedInAs(page, "MODERATOR");
  await page.goto("/elections");
  await page.getByRole("button", { name: "User menu" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Admin console" })).toHaveCount(0);
});

for (const height of [839, 667, 600]) {
  test.describe(() => {
    test.use({ viewport: { width: 375, height } }); // resizing an open page leaves the fixed bar behind

    test(`power explorer on a ${height} px high phone: the date slider stays above the Ask bar`, async ({ page, isMobile }) => {
      test.skip(!isMobile, "the Ask bar is phone-only");
      await signedInAs(page, null);
      // One node is enough for the slider, so the test does not need a filled graph.
      const node = {
        id: "n1", type: "institution", label: "Supreme Court of India", state: "occupied", personId: null, occupantName: null, photoUrl: null,
        partyAbbreviation: null, partyTagSlot: null, positionId: null, constitutionalBasis: null, constitutionalArticles: [], constitutionalBasisText: null,
        tenureStartDate: null, tenureEndDate: null, tenureMechanism: null, startDateApproximate: null, establishedOn: null, abolishedOn: null,
      };
      await page.route("**/api/graph/temporal?*", (r) => r.fulfill({ json: { data: { nodes: [node], edges: [], resolvedDate: "2026-12-29", tenures: [], rootId: "n1" } } }));
      const slider = page.getByRole("slider");
      const ask = page.locator("form").filter({ has: page.getByRole("button", { name: "Ask", exact: true }) });
      await page.goto("/power-explorer");
      await expect(slider).toBeVisible();
      expect(await page.evaluate(() => innerWidth), "page no wider than the phone").toBe(375);
      const [s, a] = [await slider.boundingBox(), await ask.boundingBox()];
      expect(s!.y + s!.height).toBeLessThanOrEqual(a!.y);
    });
  });
}
