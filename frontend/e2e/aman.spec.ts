import { expect, test, type Page } from "@playwright/test";

const Q = "Who appoints the Prime Minister?";
const SLUG_URL = /\/a\/[a-z0-9-]+$/;

async function ask(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: Q }).click();
  await expect(page).toHaveURL(SLUG_URL);
  const card = page.locator("article").filter({ hasText: "Neutrality checked" });
  await expect(card.getByRole("heading", { level: 2 })).toBeVisible();
  return card;
}

test("Aman asks, reloads, explores", async ({ page }) => {
  const card = await ask(page);
  const shortAnswer = (await card.getByRole("heading", { level: 2 }).innerText()).trim();
  expect(shortAnswer.length).toBeGreaterThan(0);
  await expect(card.getByRole("button", { name: /Article/ }).first()).toBeVisible();
  await expect(card.getByText("Neutrality checked")).toBeVisible();

  // Visual baseline; the provenance line carries the date, so mask it.
  await expect(card).toHaveScreenshot("answer-card.png", { mask: [card.locator("p", { hasText: "Neutrality checked" })] });

  await page.reload();
  await expect(page.getByRole("heading", { level: 2, name: shortAnswer })).toBeVisible();

  await page.getByRole("link", { name: "See it in Power" }).click();
  await expect(page.locator('[data-office="pm"]')).toHaveAttribute("aria-pressed", "true");
});

test("backend down: Retry shown and question kept", async ({ page }) => {
  await page.route("**/api/ask", (r) => r.abort());
  await page.goto("/");
  await page.getByRole("textbox", { name: "Ask about Indian democracy" }).fill(Q);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Ask about Indian democracy" })).toHaveValue(Q);
});
