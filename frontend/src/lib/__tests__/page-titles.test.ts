import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import en from "../../../messages/en.json";

// The root layout adds " | LokTantra" to every title.
it("no page title carries the site's name itself", () => {
  const app = join(__dirname, "../../app");
  const pages = readdirSync(app, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith("page.tsx"));
  expect(pages.length).toBeGreaterThan(10);
  expect(pages.filter((f) => /title: "[^"]*[|—] LokTantra"/.test(readFileSync(join(app, f), "utf8")))).toEqual([]);
  expect(Object.entries(en).filter(([k, v]) => /\.meta(Title|Article)$/.test(k) && / LokTantra$/.test(v)).map(([k]) => k)).toEqual([]);
});
