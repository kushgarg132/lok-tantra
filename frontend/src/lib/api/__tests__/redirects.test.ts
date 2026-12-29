import { expect, it } from "vitest";
import config from "../../../../next.config.mjs";

it.each(["/power-explorer", "/power-structure", "/graph", "/atlas", "/timeline", "/democracy-live"])("%s goes to /power, permanently, in one hop", async (source) => {
  const all = await config.redirects!();
  expect(all.filter((r) => r.source === source)).toEqual([{ source, destination: "/power", permanent: true }]);
  expect(all.some((r) => r.source === "/power")).toBe(false);
});

it.each([["/judiciary", "/power/courts"], ["/bureaucracy", "/power/administration"], ["/funding", "/elections#money"], ["/parties", "/elections"], ["/acts", "/constitution/acts"], ["/citizen-action", "/guides"], ["/learn", "/guides"], ["/simulator", "/guides"]])("%s goes to %s, permanently", async (source, destination) => {
  expect((await config.redirects!()).filter((r) => r.source === source)).toEqual([{ source, destination, permanent: true }]);
});
