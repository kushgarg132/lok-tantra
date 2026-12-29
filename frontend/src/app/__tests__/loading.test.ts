import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const HUBS = ["constitution", "coverage", "representatives"];

const files = readdirSync(APP, { recursive: true }).map(String);
const withNotFound = files.filter((f) => /(^|\/)page\.tsx$/.test(f) && readFileSync(join(APP, f), "utf8").includes("notFound(")).map((f) => dirname(f));

describe("loading states", () => {
  it.each(HUBS)("/%s has one", (hub) => expect(existsSync(join(APP, hub, "loading.tsx"))).toBe(true));

  // Elections is 5,600 elements: swapped in after a placeholder, its largest paint was 3.1 s instead of 0.9 s (five loads each time over 2.5 s).
  it("/elections has none", () => expect(existsSync(join(APP, "elections", "loading.tsx"))).toBe(false));

  // A loading state streams, and a stream has already sent its 200 when the page calls notFound().
  // One in a parent folder covers its children too.
  it("no page that can answer 404 sits under one", () => {
    expect(withNotFound.length).toBeGreaterThan(5);
    for (const page of withNotFound) {
      for (let dir = page; ; dir = dirname(dir)) {
        expect(existsSync(join(APP, dir, "loading.tsx")), `${dir}/loading.tsx: a loading state would turn this 404 into a 200`).toBe(false);
        if (dir === ".") break;
      }
    }
  });
});
