import { describe, it, expect } from "vitest";
import { OFFICE_POWERS, citedArticles } from "../office-powers";
import { statementSchema } from "@/lib/data/power-statements";
import { ARTICLES_DATA } from "@/data/constitution/articles-data";
import { POWER_ARTICLES } from "@/data/constitution/articles-powers-data";

// The 23 Institutions seed.ts upserts (it throws on a slug without statements).
const SLUGS = [
  "attorney-general", "cabinet-secretary", "cag", "chief-minister", "constitution", "council-of-ministers",
  "district-collector", "district-courts", "eci", "governor", "high-courts", "lok-sabha", "municipalities",
  "niti-aayog", "panchayat-raj", "parliament", "people", "pm", "president", "rajya-sabha", "supreme-court", "upsc",
  "vice-president",
];
// Value words the content rules ban (story Decision 3); "Supreme Court" is a name, not a value word.
const BANNED = /\b(guardian|pivot|first citizen|most powerful|powerful|supreme(?! court))\b/i;

describe("office power statements (seed data)", () => {
  it("covers every seeded Institution and nothing else", () => {
    expect(Object.keys(OFFICE_POWERS).sort()).toEqual([...SLUGS].sort());
    for (const s of SLUGS) expect(OFFICE_POWERS[s].length).toBeGreaterThan(0);
  });

  it("every statement passes the read-side schema and the content rules", () => {
    for (const [slug, statements] of Object.entries(OFFICE_POWERS)) {
      for (const st of statements) {
        expect(statementSchema.safeParse(st).success, `${slug}: ${st.text}`).toBe(true);
        expect(st.text, slug).not.toMatch(BANNED);
        expect(st.text.endsWith("."), `${slug}: no trailing period`).toBe(false);
      }
    }
  });

  it("every cited Article is in ARTICLES_DATA, once", () => {
    const have = ARTICLES_DATA.map((a) => a.number);
    expect(citedArticles().filter((n) => !have.includes(n))).toEqual([]);
    expect(new Set(have).size).toBe(have.length);
  });

  it("the added Articles sit in parts seed-constitution creates", () => {
    const parts = new Set([5, 6, 9, 9.1, 11, 14]); // subset of partsData in prisma/seed-constitution.ts
    for (const a of POWER_ARTICLES) expect(parts.has(a.partNum), a.number).toBe(true);
  });
});
