import { defineConfig, devices } from "@playwright/test";

/*
 * Prerequisites (nothing here starts the backend or the database):
 *  1. Backend running WITHOUT ANTHROPIC_API_KEY (deterministic local answers), with a Postgres
 *     that has the schema applied (`npm run db:push -w backend`). Default URL: http://127.0.0.1:4000
 *     Override with E2E_BACKEND_URL.
 *  2. Frontend built against that backend: `BACKEND_URL=$E2E_BACKEND_URL npm run build -w frontend`
 *     (next.config.mjs bakes the /api rewrite in at build time).
 * Playwright then runs `next start` on E2E_PORT (default 3100). Chromium comes from the
 * Playwright cache; set PLAYWRIGHT_CHROMIUM_EXECUTABLE to use another binary.
 */
const port = Number(process.env.E2E_PORT ?? 3100);
const backend = process.env.E2E_BACKEND_URL ?? "http://127.0.0.1:4000";
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
// "Pixel 7" is a chromium device; keep it that way so one browser build is enough.
const launchOptions = { ...(executablePath ? { executablePath } : {}) };

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.02 } },
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    launchOptions,
    // Each worker process is its own visitor: the middleware limits pages per address, and the whole suite is over that limit.
    extraHTTPHeaders: { "x-forwarded-for": `10.0.${(process.pid >> 8) & 255}.${process.pid & 255}` },
  },
  projects: [
    { name: "Pixel 7", use: { ...devices["Pixel 7"] } },
    { name: "Desktop Chrome", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: `npx next start -H 127.0.0.1 -p ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: true,
    env: { BACKEND_URL: backend, API_BASE_URL: backend },
  },
});
