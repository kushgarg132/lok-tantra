import { describe, it, expect } from "vitest";
import { OFFICE_POWERS, citedArticles } from "../office-powers";
import { statementSchema } from "@/lib/data/power-statements";
import { ARTICLES_DATA } from "@/data/constitution/articles-data";
import { POWER_ARTICLES } from "@/data/constitution/articles-powers-data";
import { officeCatalogue } from "../office-catalogue";

// The 23 Institutions seed.ts upserts and the catalogue's (both seeds throw on a slug without statements).
const SLUGS = [
  "attorney-general", "cabinet-secretary", "cag", "chief-minister", "constitution", "council-of-ministers",
  "district-collector", "district-courts", "eci", "governor", "high-courts", "lok-sabha", "municipalities",
  "niti-aayog", "panchayat-raj", "parliament", "people", "pm", "president", "rajya-sabha", "supreme-court", "upsc",
  "vice-president",
  // Story 9.1: the Institutions prisma/seed-offices.ts creates from office-catalogue.json.
  ...officeCatalogue.institutions.map((i) => i.slug),
  "state-legislative-council", // Story 10.12: prisma/seed-council-seats.ts
];
// Copy of partsData numbers in prisma/seed-constitution.ts (declared inside main(), not importable).
const PARTS = [1, 2, 3, 4, 4.1, 5, 6, 8, 9, 9.1, 10, 11, 12, 13, 14, 14.1, 15, 16, 17, 18, 19, 20, 21, 22];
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

  it("every Article sits in a part seed-constitution creates", () => {
    const parts = new Set(PARTS); // partsData in prisma/seed-constitution.ts
    expect(POWER_ARTICLES.length).toBeGreaterThan(0);
    for (const a of ARTICLES_DATA) expect(parts.has(a.partNum), a.number).toBe(true);
  });
});
