import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "../..");
const files = readdirSync(SRC, { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f) && !f.includes("__tests__"));
const name = (f: string) => f.replace(/\.tsx?$/, "");
const source = new Map(files.map((f) => [name(f), readFileSync(join(SRC, f), "utf8")]));

/** Modules a file loads with it: `import … from "x"` and `import "x"`, not `import type` and not `import("x")`. */
function staticImports(file: string): string[] {
  const found = Array.from(source.get(file)!.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm)).map((m) => m[1]);
  return found.map((s) => (s.startsWith("@/") ? s.slice(2) : s.startsWith(".") ? posix.join(posix.dirname(file), s) : s));
}
const importersOf = (targets: string[]) => Array.from(source.keys()).filter((f) => staticImports(f).some((i) => targets.includes(i))).sort();

// One Astryx button in the first load costs 56 KB, and Home has 19 KB left under its 200 KB limit.
const LAZY = ["components/auth/AccountMenu", "components/ui/Dialog"];

describe("Astryx components load on use, not with the page", () => {
  it("only the lazy files import them", () => {
    expect(Array.from(source.keys()).filter((f) => staticImports(f).some((i) => i.startsWith("@astryxdesign/core"))).sort()).toEqual(LAZY);
  });

  it("the lazy files are reached through dynamic() only", () => {
    expect(importersOf(LAZY)).toEqual(["components/shell/CommandDialog"]); // itself behind dynamic(), checked next
    expect(importersOf(["components/shell/CommandDialog"])).toEqual([]);
    expect(source.get("components/coverage/ReportError")).toContain('import("@/components/ui/Dialog")');
  });
});
