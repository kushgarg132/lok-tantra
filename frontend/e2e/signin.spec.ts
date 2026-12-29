import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** The auth API, answered here: 200 and `role` for the right password, 401 for "wrong". */
async function authApi(page: Page, role: string) {
  let user: object | null = null;
  await page.route("**/api/auth/me", (r) => r.fulfill({ json: { user } }));
  await page.route("**/api/auth/login", (r) => {
    if (r.request().postDataJSON().password === "wrong") return r.fulfill({ status: 401, json: { error: "Invalid email or password" } });
    user = { id: "u1", name: "Asha Rao", email: "asha@example.test", role };
    return r.fulfill({ json: { user } });
  });
}

async function signIn(page: Page, password: string) {
  await page.getByLabel("Email").fill("asha@example.test");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("main").getByRole("button", { name: "Sign in", exact: true }).click();
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme });

    test("admin signs in and lands in the console", async ({ page }) => {
      await authApi(page, "ADMIN");
      await page.goto("/auth/signin?from=%2Felections");
      const sent = page.waitForRequest((r) => new URL(r.url()).pathname === "/admin");
      await signIn(page, "right-password");
      await sent;
    });

    test("callbackUrl still wins", async ({ page }) => {
      await authApi(page, "ADMIN");
      await page.goto("/auth/signin?callbackUrl=/admin/updates");
      const sent = page.waitForRequest((r) => new URL(r.url()).pathname === "/admin/updates");
      await signIn(page, "right-password");
      await sent;
    });

    test("a wrong password is announced and the email stays", async ({ page }) => {
      await authApi(page, "USER");
      await page.goto("/auth/signin");
      await signIn(page, "wrong");
      await expect(page.getByRole("main").getByRole("alert")).toHaveText("Invalid email or password");
      await expect(page.getByLabel("Email")).toHaveValue("asha@example.test");
    });

    test("password managers can fill it", async ({ page }) => {
      await authApi(page, "USER");
      await page.goto("/auth/signin");
      await expect(page.getByLabel("Email")).toHaveAttribute("autocomplete", "username");
      await expect(page.getByLabel("Password")).toHaveAttribute("autocomplete", "current-password");
      await page.getByRole("button", { name: "Create an account" }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Create an account");
      await expect(page.getByLabel(/^Password/)).toHaveAttribute("autocomplete", "new-password");
      await expect(page.getByLabel(/^Password/)).toHaveAttribute("minlength", "10");
    });

    test("one main landmark, one narrow panel, no serious axe findings", async ({ page }) => {
      await authApi(page, "USER");
      await page.goto("/auth/signin");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in");
      await expect(page.locator("main")).toHaveCount(1);
      expect((await page.locator("main .glass").boundingBox())!.width).toBeLessThanOrEqual(420);
      const { violations } = await new AxeBuilder({ page }).exclude("iframe").analyze();
      expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
    });
  });
}

// Google's script is replaced by one that records how it was asked to draw the button.
test("Google's button follows the theme and fits a 320 px phone", async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID, "the button needs NEXT_PUBLIC_GOOGLE_CLIENT_ID at build time and here");
  await authApi(page, "USER");
  await page.route("https://accounts.google.com/gsi/client", (r) => r.fulfill({
    contentType: "text/javascript",
    body: `window.google={accounts:{id:{initialize(){},renderButton(el,o){const b=document.createElement("div");b.dataset.google=o.theme;b.style.width=o.width+"px";b.style.height="40px";el.append(b)}}}}`,
  }));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/auth/signin");
  const button = page.locator("[data-google]");
  await expect(button).toHaveCount(1);
  await expect(button).toHaveAttribute("data-google", "outline");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(button).toHaveCount(1);
  await expect(button).toHaveAttribute("data-google", "filled_black");
});
