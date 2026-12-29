import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const src = join(__dirname, "../..");
const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => /\.(tsx?|css)$/.test(f) && !f.includes("__tests__"));

// The design before phase 5. `glass` and `glass-liquid` are the new navigation's own surface.
const OLD = /\b(?:saffron|navy|chakra|ashoka|slate)-\d+|\bgradient-(?:saffron|tricolor|hero)\b|\bbadge-(?:saffron|navy|chakra)\b|\bcard-interactive\b|\bsection-(?:sub)?heading\b|\bdark:[a-z[]|from "(?:zustand|@tanstack\/react-query)/;

it("finds the source files", () => expect(files.length).toBeGreaterThan(100));
it("nothing uses the old colours, the old card and badge styles, the dark: variant or an unused library", () => {
  expect(files.filter((f) => OLD.test(readFileSync(join(src, f), "utf8")))).toEqual([]);
});
