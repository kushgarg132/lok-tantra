import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loktantraTheme as theme } from "../loktantra";

const globals = readFileSync("src/app/globals.css", "utf8");

describe("LokTantra theme", () => {
  it("the committed CSS is built from the current source", () => {
    execFileSync("npx", ["astryx", "theme", "build", "theme/loktantra.ts", "--check"]); // exits 1 when stale
  }, 30_000);

  it("holds the spec's pairs, Refract first and Dusk second", () => {
    expect(theme.tokens["--color-background-body"]).toBe("light-dark(oklch(98.2% .006 95), oklch(19% .02 268))");
    expect(theme.tokens["--color-text-primary"]).toBe("light-dark(oklch(23% .035 245), oklch(96% .006 75))");
    expect(theme.tokens["--color-text-secondary"]).toBe("light-dark(oklch(38% .035 245), oklch(84% .012 262))");
    expect(theme.tokens["--color-accent"]).toBe("light-dark(oklch(46% .12 236), oklch(80% .10 274))");
  });

  it("is the one source of colour: globals.css has no .dark overrides of our tokens", () => {
    expect(globals).not.toMatch(/\.dark\s*\{[^}]*--color-/);
  });
});
