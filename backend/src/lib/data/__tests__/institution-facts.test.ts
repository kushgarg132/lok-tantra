import { describe, expect, it } from "vitest";
import catalogue from "../../../../prisma/data/office-catalogue.json";
import text from "../../../../prisma/data/constitution.json";
import { SHARED_HIGH_COURT } from "../high-courts";
import * as courts from "@/data/courts";
import * as administration from "@/data/administration";
import type { Sourced } from "@/data/courts";

const { HIGH_COURTS, COURT_STEPS, WRITS } = courts;
const { LADDERS, SERVICES } = administration;
const flat = (s: string) => s.replace(/\((\d+[A-Z]*|[a-z]{1,4})\)/g, " ").replace(/[^A-Za-z0-9]+/g, " ").trim().toLowerCase();
const articles = new Map(text.articles.map((a) => [a.number, a.text]));
const chiefs = catalogue.offices.filter((o) => /^hc\..+\.chief-justice$/.test(o.key));
const sources: Sourced[] = [...HIGH_COURTS, ...COURT_STEPS, ...WRITS, ...LADDERS.union, ...LADDERS.state, ...SERVICES].map((x) => x.source);

describe("facts about courts and administration", () => {
  it("has the 25 High Courts of the office catalogue", () => {
    expect(HIGH_COURTS.map((h) => `${h.key}.chief-justice`).sort()).toEqual(chiefs.map((o) => o.key).sort());
    expect(HIGH_COURTS).toHaveLength(25);
  });
  it("puts every State and Union Territory under one court, as the place pages do", () => {
    for (const h of HIGH_COURTS) {
      const own = chiefs.find((o) => o.key === `${h.key}.chief-justice`)!.jurisdiction;
      const shared = Object.keys(SHARED_HIGH_COURT).filter((s) => `hc.${SHARED_HIGH_COURT[s]}` === h.key);
      expect([...h.states].sort(), h.key).toEqual(Array.from(new Set([own, ...shared])).sort());
    }
    const all = HIGH_COURTS.flatMap((h) => h.states);
    expect(new Set(all).size).toBe(all.length);
  });
  it("adds up to the official total of 1,122 judges", () => {
    expect(HIGH_COURTS.reduce((n, h) => n + (h.strength ?? 0), 0)).toBe(1122);
  });
  it("has 38 judges' posts in the Supreme Court, with a source later than the change of May 2026", () => {
    expect(courts.SUPREME_COURT.strength).toBe(38);
    expect(courts.SUPREME_COURT.source.url).not.toBe(HIGH_COURTS[0].source.url);
  });
  it("has five writs and three all-India services", () => {
    expect(WRITS.map((w) => w.name)).toEqual(["Habeas corpus", "Mandamus", "Prohibition", "Certiorari", "Quo warranto"]);
    expect(SERVICES.map((s) => s.short)).toEqual(["IAS", "IPS", "IFoS"]);
  });
  it("gives a source with an address for every entry, and quotes Articles word for word", () => {
    for (const s of sources) {
      expect(s.label).toBeTruthy();
      expect(s.url).toMatch(/^https:\/\//);
      if (s.article && s.quote) expect(flat(articles.get(s.article) ?? ""), s.quote).toContain(flat(s.quote));
    }
  });
  it("names a source for the seats and areas, which the reply on judges' posts does not give", () => {
    expect(courts.COURT_AREAS.url).toMatch(/^https:\/\//);
  });
  it("cites no repealed criminal law", () => {
    expect(JSON.stringify([courts, administration])).not.toMatch(/CrPC|\bIPC\b|Section 144|Penal Code|Code of Criminal Procedure/);
  });
});
