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
  await expect(page.getByRole("menuitem", { name: "Admin console" })).toHaveAttribute("href", "/admin");
  await expect(page.getByRole("menuitem", { name: "Review queue" })).toHaveAttribute("href", "/admin/updates");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem", { name: "Admin console" })).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("moderator: no console link, the pages would refuse them", async ({ page }) => {
  await signedInAs(page, "MODERATOR");
  await page.goto("/elections");
  await page.getByRole("button", { name: "User menu" }).click();
  await expect(page.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Admin console" })).toHaveCount(0);
});

test("theme from the account menu", async ({ page }) => {
  await signedInAs(page, "USER");
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/terms");
  await page.getByRole("button", { name: "User menu" }).click();
  await expect(page.getByRole("menuitemradio", { name: "System" })).toBeChecked();
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("an admin link in the menu does not reload the app", async ({ page }) => {
  await signedInAs(page, "ADMIN");
  await page.goto("/terms");
  await page.evaluate(() => { (window as unknown as { kept: boolean }).kept = true; });
  await page.getByRole("button", { name: "User menu" }).click();
  await page.getByRole("menuitem", { name: "Admin console" }).click();
  await expect(page).toHaveURL(/\/auth\/signin\?callbackUrl=%2Fadmin$/); // no real session here, so the middleware sends it on
  expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
});
