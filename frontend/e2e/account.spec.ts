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

test("power explorer on a phone: the date slider stays above the Ask bar", async ({ page, isMobile }) => {
  test.skip(!isMobile, "the Ask bar is phone-only");
  await signedInAs(page, null);
  await page.goto("/power-explorer");
  const slider = page.getByRole("slider");
  await expect(slider).toBeVisible();
  const ask = page.locator("form").filter({ has: page.getByRole("button", { name: "Ask", exact: true }) });
  const [s, a] = [await slider.boundingBox(), await ask.boundingBox()];
  expect(s!.y + s!.height).toBeLessThanOrEqual(a!.y);
});
