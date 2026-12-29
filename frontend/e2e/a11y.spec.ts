import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const Q = "Who appoints the Prime Minister?";

async function expectNoSevere(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const severe = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(severe.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

test("axe: home", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNoSevere(page);
});

test("axe: answer page", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: Q }).click();
  await expect(page).toHaveURL(/\/a\/[a-z0-9-]+$/);
  await expect(page.getByRole("heading", { level: 2 })).toBeVisible();
  await page.goto(page.url()); // the permanent /a/<slug> page, server-rendered
  await expect(page.getByRole("heading", { level: 2 })).toBeVisible();
  await expectNoSevere(page);
});

test("axe: command dialog open", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle"); // hydrated, so the shortcut listener is attached
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectNoSevere(page);
});

test("keyboard path: type, Enter, reach Share", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const box = page.getByRole("textbox", { name: "Ask about Indian democracy" });
  await box.focus();
  await page.keyboard.type(Q);
  await page.keyboard.press("Enter");
  const share = page.getByRole("button", { name: "Share" });
  await expect(share).toBeVisible();
  for (let i = 0; i < 40 && !(await share.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(share).toBeFocused();
});
