import { expect, test } from "@playwright/test";

for (const device of ["light", "dark"] as const) {
  test(`no choice, ${device} device: right theme before any app code, right fonts`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: device });
    const fonts: string[] = [];
    page.on("response", (r) => { if (r.request().resourceType() === "font") fonts.push(r.url()); });
    await page.route("**/_next/static/**/*.js", (r) => r.abort()); // only the inline script runs
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", device);
    const family = await page.getByRole("heading", { level: 1 }).evaluate((h) => getComputedStyle(h).fontFamily);
    expect(family).toContain(device === "dark" ? "Wix Madefor" : "Funnel");
    await page.waitForLoadState("networkidle");
    expect(fonts.length).toBeLessThanOrEqual(2);
  });
}

test("a choice in the footer survives a reload; System follows the device again", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/terms");
  const html = page.locator("html");
  const group = page.getByRole("group", { name: "Theme" });
  await expect(group.getByRole("radio", { name: "System" })).toBeChecked();
  await group.getByText("Light").click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(group.getByRole("radio", { name: "Light" })).toBeChecked();
  await group.getByText("System").click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html).toHaveAttribute("data-theme", "light");
});

test("storage blocked: the switch still works for the visit", async ({ page }) => {
  await page.addInitScript(() => {
    for (const m of ["getItem", "setItem"] as const) Storage.prototype[m] = () => { throw new DOMException("denied", "SecurityError"); };
  });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/terms");
  await page.getByRole("group", { name: "Theme" }).getByText("Dark").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

for (const device of ["light", "dark"] as const) {
  test(`Hindi text uses Noto Sans Devanagari, ${device}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: device });
    await page.goto("/");
    const loaded = await page.getByRole("heading", { level: 1 }).evaluate(async (h) => {
      h.textContent = "भारत के प्रधानमंत्री";
      h.getBoundingClientRect();
      await document.fonts.ready;
      return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replaceAll('"', ""));
    });
    expect(loaded).toContain("Noto Sans Devanagari");
  });
}

test("the Power canvas is light on a light device with no choice made", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.route("**/api/graph/temporal?*", () => {}); // stays on the loading canvas
  await page.goto("/power-explorer");
  await expect(page.locator("[aria-busy=true]").filter({ hasText: "Loading the power graph" })).toHaveCSS("background-color", "rgb(239, 246, 255)");
});
