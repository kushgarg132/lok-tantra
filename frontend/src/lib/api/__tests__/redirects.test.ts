import { expect, it, vi } from "vitest";
import config from "../../../../next.config.mjs";

it.each(["/power-explorer", "/power-structure", "/graph", "/atlas", "/timeline", "/democracy-live"])("%s goes to /power, permanently, in one hop", async (source) => {
  const all = await config.redirects!();
  expect(all.filter((r) => r.source === source)).toEqual([{ source, destination: "/power", permanent: true }]);
  expect(all.some((r) => r.source === "/power")).toBe(false);
});

it.each([["/judiciary", "/power/courts"], ["/bureaucracy", "/power/administration"], ["/funding", "/elections#money"], ["/parties", "/elections"], ["/acts", "/constitution/acts"], ["/citizen-action", "/guides"], ["/learn", "/guides"], ["/simulator", "/guides"]])("%s goes to %s, permanently", async (source, destination) => {
  expect((await config.redirects!()).filter((r) => r.source === source)).toEqual([{ source, destination, permanent: true }]);
});

it("/representatives goes to /me before the page starts once coverage is public (a forward from a started page shifts it by 0.11)", async () => {
  const rule = async () => (await config.redirects!()).filter((r) => r.source === "/representatives");
  expect(await rule()).toEqual([]);
  vi.stubEnv("COVERAGE_PUBLIC", "true");
  expect(await rule()).toEqual([{ source: "/representatives", destination: "/me", permanent: false }]);
  vi.unstubAllEnvs();
});
