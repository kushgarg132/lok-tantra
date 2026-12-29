import { expect, test, type Page } from "@playwright/test";

const blurred = (page: Page) => page.evaluate(() => [...document.querySelectorAll("body *")]
  .filter((e) => getComputedStyle(e).backdropFilter !== "none" && (e as HTMLElement).offsetParent !== null || (getComputedStyle(e).position === "fixed" && getComputedStyle(e).backdropFilter !== "none" && e.getBoundingClientRect().width > 0))
  .length);

test("glass is used, on no more than three surfaces", async ({ page }) => {
  for (const path of ["/", "/elections"]) {
    await page.goto(path);
    const n = await blurred(page);
    expect(n, path).toBeGreaterThan(0);
    expect(n, path).toBeLessThanOrEqual(3);
  }
});

for (const feature of [{ name: "prefers-reduced-transparency", value: "reduce" }, { name: "prefers-contrast", value: "more" }]) {
  test(`solid with ${feature.name}: ${feature.value}`, async ({ page }) => {
    await (await page.context().newCDPSession(page)).send("Emulation.setEmulatedMedia", { features: [feature] });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect(await blurred(page)).toBe(0);
    const alphas = await page.locator(".glass").evaluateAll((els) => els.map((e) => {
      const c = document.createElement("canvas").getContext("2d")!;
      c.fillStyle = getComputedStyle(e).backgroundColor;
      c.fillRect(0, 0, 1, 1);
      return c.getImageData(0, 0, 1, 1).data[3];
    }));
    expect(alphas.length).toBeGreaterThan(0);
    expect(new Set(alphas)).toEqual(new Set([255]));
  });
}

test("the scene shows on Home, Power and sign-in, not on reading pages", async ({ page }) => {
  const images: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/scene-")) images.push(r.url()); });
  for (const [path, n] of [["/", 1], ["/power-explorer", 1], ["/auth/signin", 1], ["/elections", 0]] as const) {
    await page.goto(path);
    await expect(page.locator(".scene"), path).toHaveCount(n);
  }
  expect(new Set(images).size, "only this theme's and this width's picture").toBe(1);
});
