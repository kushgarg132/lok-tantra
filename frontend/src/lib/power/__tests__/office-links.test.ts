import { describe, expect, it } from "vitest";
import { OFFICE_CARDS, officeByTitle } from "@/data/office-cards";
import { OFFICE_FACTS, OFFICE_LINKS } from "@/data/office-links";

const sources = [
  ...OFFICE_LINKS.flatMap((l) => [l.source, ...(l.also ?? [])]),
  ...Object.values(OFFICE_FACTS).flatMap((f) => [f.existsFrom.source, ...f.removal.sources, ...f.term.sources]),
];

describe("office links (release gate: every fact has a source)", () => {
  it("has the twelve cards, once each", () => {
    expect(OFFICE_CARDS).toHaveLength(12);
    expect(new Set(OFFICE_CARDS.map((c) => c.id)).size).toBe(12);
  });

  it("every fact has a quote and an official https source", () => {
    expect(sources.length).toBeGreaterThan(30);
    for (const s of sources) {
      expect(s.quote.length, s.label).toBeGreaterThan(15);
      expect(s.url, s.label).toMatch(/^https:\/\//);
      expect(new URL(s.url).hostname, s.label).toMatch(/\.(gov|nic)\.in$|^sansad\.in$/);
    }
  });

  it("every office has a removal and a term with a source", () => {
    for (const c of OFFICE_CARDS) {
      expect(OFFICE_FACTS[c.id].id).toBe(c.id);
      expect(OFFICE_FACTS[c.id].removal.sources.length, c.id).toBeGreaterThan(0);
      expect(OFFICE_FACTS[c.id].term.sources.length, c.id).toBeGreaterThan(0);
    }
  });

  it("a quote says what its text says about age and pleasure", () => {
    for (const f of Object.values(OFFICE_FACTS).flatMap((x) => [x.removal, x.term])) {
      const quotes = f.sources.map((s) => s.quote).join(" ");
      if (/age of 65/.test(f.text)) expect(quotes, f.text).toMatch(/sixty-five/);
      if (/pleasure/.test(f.text)) expect(quotes, f.text).toMatch(/pleasure/);
    }
  });

  it("links every Article quote to our Constitution page, which holds the full text", () => {
    for (const s of sources) expect(s.article, s.label).toBe(/^Article (\d+[A-Z]*)/.exec(s.label)?.[1] ?? null);
  });

  it("no link joins an office to itself or repeats on one date", () => {
    for (const l of OFFICE_LINKS) expect(l.from).not.toBe(l.to);
    for (const date of ["1950-02-01", "2015-01-01", "2024-01-01", "2024-01-02", "2026-12-29"]) {
      const keys = OFFICE_LINKS.filter((l) => (!l.start || l.start <= date) && (!l.end || date <= l.end)).map((l) => `${l.from}|${l.to}|${l.kind}`);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys).toContain("president|eci|appoints");
    }
  });

  it("does not repeat the old seed's errors", () => {
    expect(OFFICE_LINKS.some((l) => l.from === "pm" && l.to === "council-of-ministers" && l.kind === "appoints")).toBe(false);
    expect(OFFICE_LINKS.some((l) => l.from === "president" && l.kind === "reports-to")).toBe(false);
  });

  it("finds an office by its holder's title, the person's own office first", () => {
    expect(officeByTitle("Prime Minister of India")).toBe("pm");
    expect(officeByTitle("Vice President of India")).toBe("vice-president");
    expect(officeByTitle("Chief Election Commissioner of India")).toBe("eci");
    expect(officeByTitle("Governor of Kerala")).toBeNull();
  });
});
