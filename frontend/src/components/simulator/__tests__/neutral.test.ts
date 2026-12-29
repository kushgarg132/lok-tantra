import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import ls from "@/data/ls-2024.json";

const DIR = join(__dirname, "..");
const DATA = join(__dirname, "../../../../../shared/src/data/lawmaking");
const read = (dir: string) => readdirSync(dir).filter((f) => /\.tsx?$/.test(f)).map((f) => [f, readFileSync(join(dir, f), "utf8")] as const);
// Short codes that are also ordinary words or marks here ("CPI" is a price index too) are covered by the full names.
const names = ls.parties.flatMap((p) => [p.name, ...(p.code.length > 3 || ["BJP", "INC", "TDP", "DMK", "RJD"].includes(p.code) ? [p.code] : [])]).filter((n) => n !== "Independent" && n !== "IND");

it("the simulators name no party and no ruling side", () => {
  for (const [file, text] of [...read(DIR), ...read(DATA)]) {
    for (const n of names) expect(new RegExp(`\\b${n.replace(/[()]/g, "\\$&")}(?!\\w)`).test(text), `${n} in ${file}`).toBe(false);
    expect(text, file).not.toMatch(/\bNDA\b|\bUPA\b|ruling party gov|[Rr]uled\b/);
  }
});
it("only the bill and the amendment are left", () => {
  expect(read(DIR).map(([f]) => f).sort()).toEqual(["BillPipelineSim.tsx", "ConstitutionalAmendmentSim.tsx", "LawmakingSimulator.tsx"]);
});
