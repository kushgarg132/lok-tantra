import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { officeCatalogue } from "../office-catalogue";
import { statesUtsFile } from "../eci";
import { OFFICE_QIDS } from "@/lib/updater/adapters/wikidata-offices";

// Story 9.1 AC 2. The counts are literals worked out by hand from the story's decisions (D-3 to D-5), not from the file:
//  Union A 14: President, VP, PM, Attorney General, 3 minister ranks, CJI, SC judges, CAG, CEC, ECs, UPSC Chair, Finance Commission Chair
//  Union B 6: NHRC, CVC, CIC, RBI Governor, Cabinet Secretary, Secretaries
//  Parliament A 5: Lok Sabha Speaker and Deputy Speaker, Rajya Sabha Deputy Chairman, 2 Leaders of Opposition
//  State A 123: 36 Heads (28 Governors, 5 LGs, 3 Administrators) + 31 CMs + 31 Speakers + 25 HC Chief Justices
//  State B 191: 31 Minister ranks + 31 Deputy Speakers + 25 HC judges + 34 Chief Secretaries + 34 police heads + 36 SECs
const { offices, institutions } = officeCatalogue;
const seedSrc = readFileSync(path.join(__dirname, "../../seed.ts"), "utf8");
const seededSlugs = Array.from(seedSrc.matchAll(/\{ slug: "([a-z-]+)", name: /g)).map((m) => m[1]);
const count = (pred: (o: (typeof offices)[number]) => boolean) => offices.filter(pred).length;
const suffix = (k: string) => k.slice(k.lastIndexOf(".") + 1);

describe("office catalogue (Story 9.1)", () => {
  it("has the hand-counted Offices per Layer and Tier", () => {
    const by = (layer: string, tier: string) => count((o) => o.layer === layer && o.tier === tier);
    expect([by("UNION", "A"), by("UNION", "B"), by("PARLIAMENT", "A"), by("PARLIAMENT", "B"), by("STATE", "A"), by("STATE", "B")])
      .toEqual([14, 6, 5, 0, 123, 191]);
    expect(offices).toHaveLength(339);
  });

  it("has the right number of each State Office", () => {
    const n = (s: string) => count((o) => suffix(o.key) === s);
    expect(n("governor") + n("lieutenant-governor") + n("administrator")).toBe(36);
    expect([n("governor"), n("lieutenant-governor"), n("administrator")]).toEqual([28, 5, 3]);
    expect([n("chief-minister"), n("minister"), n("speaker"), n("deputy-speaker")]).toEqual([31, 31, 31, 31]);
    expect([n("chief-secretary"), n("police-head"), n("state-election-commissioner")]).toEqual([34, 34, 36]);
    expect([count((o) => o.key.startsWith("hc.") && suffix(o.key) === "chief-justice"), count((o) => o.key.startsWith("hc.") && suffix(o.key) === "judges")]).toEqual([25, 25]);
  });

  it("has unique keys and unique (institution, Jurisdiction, title)", () => {
    expect(new Set(offices.map((o) => o.key)).size).toBe(offices.length);
    expect(new Set(offices.map((o) => `${o.institution}|${o.jurisdiction}|${o.title}`)).size).toBe(offices.length);
  });

  it("puts Union and Parliament Offices under India and every State Office under a known State/UT", () => {
    const codes = new Set(statesUtsFile.rows.map((s) => s.isoCode));
    for (const o of offices) {
      if (o.layer === "STATE") expect(codes.has(o.jurisdiction), o.key).toBe(true);
      else expect(o.jurisdiction, o.key).toBe("IN");
      if (o.key.startsWith("state.")) expect(o.key.split(".")[1], o.key).toBe(o.jurisdiction);
    }
  });

  it("links every Office to a seeded or catalogue Institution, and adds no Institution seed.ts already has", () => {
    expect(seededSlugs).toHaveLength(23);
    const known = new Set([...seededSlugs, ...institutions.map((i) => i.slug)]);
    for (const o of offices) expect(known.has(o.institution), o.key).toBe(true);
    for (const i of institutions) {
      expect(seededSlugs, i.slug).not.toContain(i.slug);
      expect(seededSlugs, `${i.slug}: parent must exist before seed-offices runs`).toContain(i.parentSlug);
    }
  });

  it("has every Wikidata-mapped Office with the same Institution and title, so the two seeds never duplicate one", () => {
    const rows = new Set(offices.map((o) => `${o.institution}|${o.title}`));
    for (const q of OFFICE_QIDS) expect(rows.has(`${q.institution}|${q.title}`), q.title).toBe(true);
  });

  it("holds no seat and no District Office", () => {
    for (const o of offices) expect(o.title, o.key).not.toMatch(/^Member of |District|Collector|Superintendent of Police/);
  });

  it("marks the multi-holder Offices (story D-1) and only those", () => {
    expect(offices.filter((o) => o.multiHolder).map((o) => o.key).filter((k) => !k.startsWith("state.") && !k.startsWith("hc."))).toEqual([
      "union.cabinet-minister", "union.minister-of-state-ic", "union.minister-of-state", "union.supreme-court-judge",
      "union.election-commissioner", "union.secretary",
    ]);
    expect(count((o) => o.multiHolder)).toBe(6 + 31 + 25);
  });
});
