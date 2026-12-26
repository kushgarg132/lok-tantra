import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { acCode, assemblyFile, lokSabhaPcsFile, pcCode, rajyaSabhaFile, statesUtsFile } from "../eci";

// Counts below are literals from the official sources, not computed from the files:
//  - 543 PCs: 412 general + 84 SC + 47 ST (ECI Delimitation Order 2008; J&K 5, Ladakh 1)
//  - Rajya Sabha: 233 by State/UT (Constitution, Fourth Schedule, Total [233]) + 12 nominated (Art. 80) = 245
const seedSrc = readFileSync(path.join(__dirname, "../../seed.ts"), "utf8");
const seedStates = Array.from(seedSrc.matchAll(/\{ name: "([^"]+)", code: "(\w\w)", type: "(state|ut)", capital: "[^"]*", lsSeats: (\d+), rsSeats: (\d+)/g))
  .map((m) => ({ name: m[1], code: m[2], type: m[3], ls: Number(m[4]), rs: Number(m[5]) }));

describe("ECI / Constitution source files", () => {
  const states = statesUtsFile.rows;
  const pcs = lokSabhaPcsFile.rows;

  it("has 28 States and 8 UTs, unique codes, ISO format", () => {
    expect(states).toHaveLength(36);
    expect(states.filter((s) => s.kind === "state")).toHaveLength(28);
    expect(states.filter((s) => s.kind === "ut")).toHaveLength(8);
    expect(new Set(states.map((s) => s.isoCode)).size).toBe(36);
    expect(new Set(states.map((s) => s.legacyCode)).size).toBe(36);
  });

  it("matches the StateUT rows in seed.ts (name, legacy code, kind)", () => {
    expect(seedStates).toHaveLength(36);
    expect(states.map((s) => [s.name, s.legacyCode, s.kind])).toEqual(seedStates.map((s) => [s.name, s.code, s.type]));
  });

  it("has 543 PCs with the official reservation totals", () => {
    expect(pcs).toHaveLength(543);
    expect(pcs.filter((p) => p.reservation === "SC")).toHaveLength(84);
    expect(pcs.filter((p) => p.reservation === "ST")).toHaveLength(47);
    expect(pcs.filter((p) => p.reservation === "GEN")).toHaveLength(412);
  });

  it("has well-formed, unique PC codes under known States", () => {
    const iso = new Set(states.map((s) => s.isoCode));
    const codes = pcs.map((p) => pcCode(p.stateIso, p.number));
    expect(new Set(codes).size).toBe(543);
    for (const c of codes) expect(c).toMatch(/^PC-IN-[A-Z]{2}-\d{1,2}$/);
    for (const p of pcs) expect(iso.has(p.stateIso)).toBe(true);
  });

  it("numbers PCs 1..n per State, and n equals seed.ts lsSeats", () => {
    for (const s of states) {
      const nums = pcs.filter((p) => p.stateIso === s.isoCode).map((p) => p.number).sort((a, b) => a - b);
      const ls = seedStates.find((x) => x.code === s.legacyCode)!.ls;
      expect(nums, s.name).toEqual(Array.from({ length: ls }, (_, i) => i + 1));
    }
  });

  it("allots 233 Rajya Sabha seats by State plus 12 nominated = 245, matching seed.ts rsSeats", () => {
    const rs = rajyaSabhaFile.states;
    expect(rs.reduce((n, s) => n + s.seats, 0)).toBe(233);
    expect(rajyaSabhaFile.nominated).toBe(12);
    expect(new Set(rs.map((s) => s.stateIso)).size).toBe(rs.length);
    for (const s of states) {
      const want = seedStates.find((x) => x.code === s.legacyCode)!.rs;
      expect(rs.find((r) => r.stateIso === s.isoCode)?.seats ?? 0, s.name).toBe(want);
    }
  });

  it("has 4,123 Assembly Constituencies, numbered 1..n in the 28 States and 3 UTs with a Legislature (Story 10.2)", () => {
    const acs = assemblyFile.rows;
    expect(acs).toHaveLength(4123);
    const perState = Object.fromEntries(assemblyFile.states.map((s) => [s.stateIso.slice(3), acs.filter((a) => a.stateIso === s.stateIso).map((a) => a.number)]));
    expect(Object.fromEntries(Object.entries(perState).map(([k, v]) => [k, v.length]))).toEqual({
      AP: 175, AR: 60, AS: 126, BR: 243, CG: 90, DL: 70, GA: 40, GJ: 182, HR: 90, HP: 68, JK: 90, JH: 81, KA: 224, KL: 140, MP: 230, MH: 288,
      MN: 60, ML: 60, MZ: 40, NL: 60, OD: 147, PY: 30, PB: 117, RJ: 200, SK: 32, TN: 234, TS: 119, TR: 60, UP: 403, UK: 70, WB: 294,
    });
    for (const [k, v] of Object.entries(perState)) expect(v, k).toEqual(v.map((_, i) => i + 1));
    const count = (r: string) => acs.filter((a) => a.reservation === r).length;
    expect([count("SC"), count("ST"), count("BL"), count("SANGHA")]).toEqual([614, 556, 12, 1]);
    expect(acCode("IN-UP", 403)).toBe("AC-IN-UP-403");
    for (const s of assemblyFile.states) expect(assemblyFile.sources[s.source], s.stateIso).toBeDefined();
    // Names are names: nothing of the extent column, no broken words.
    for (const a of acs) expect(a.name, acCode(a.stateIso, a.number)).toMatch(/^[A-Z][A-Za-z.]*(?:[ -]\(?[A-Z&a-z][A-Za-z.]*\)?|-\d)*$/);
  });

  it("records a source with a retrieval date for every file", () => {
    for (const f of [statesUtsFile, lokSabhaPcsFile, rajyaSabhaFile]) {
      expect(f.source.url).toMatch(/^https:\/\//);
      expect(f.source.retrievedOn).toBe("2026-12-16");
    }
  });
});

describe("no Jurisdiction delete path (AC5)", () => {
  it("never calls jurisdiction.delete/deleteMany in src, scripts or prisma", () => {
    const root = path.join(__dirname, "../../../..");
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        if (f === "node_modules" || f === "__tests__" || f === "migrations") continue;
        const p = path.join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith(".ts") && /jurisdiction(Alias)?\.delete(Many)?\(/i.test(readFileSync(p, "utf8"))) hits.push(p);
      }
    };
    for (const d of ["src", "scripts", "prisma"]) walk(path.join(root, "backend", d));
    expect(hits).toEqual([]);
  });
});
