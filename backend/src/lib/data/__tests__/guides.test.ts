import { describe, expect, it } from "vitest";
import text from "../../../../prisma/data/constitution.json";
import ls from "@/data/ls-2024.json";
import { GUIDES } from "@/data/guides";

const flat = (s: string) => s.replace(/\((\d+[A-Z]*|[a-z]{1,4})\)/g, " ").replace(/[^A-Za-z0-9]+/g, " ").trim().toLowerCase();
const articles = new Map(text.articles.map((a) => [a.number, a.text]));
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const all = JSON.stringify(GUIDES);

describe("the guides", () => {
  it("are the sixteen we planned", () => {
    expect(GUIDES.map((g) => g.slug)).toEqual([
      "rti", "vote", "grievance", "pil", "protest", "contest", "bill", "amendment",
      "constitution", "federalism", "elections", "judiciary", "legislature", "executive", "emergency", "ethics",
    ]);
    expect(GUIDES.map((g) => g.kind)).toEqual([...Array(6).fill("do"), "how", "how", ...Array(8).fill("lesson")]);
  });
  it("rest every step on a source, and quote Articles word for word", () => {
    for (const g of GUIDES) {
      expect(g.steps.length, g.slug).toBeGreaterThan(2);
      for (const s of g.steps) {
        expect(s.source.label, `${g.slug}: ${s.title}`).toBeTruthy();
        expect(s.source.url).toMatch(/^https:\/\//);
        if (s.source.article) expect(flat(articles.get(s.source.article) ?? ""), `${g.slug}: ${s.source.quote}`).toContain(flat(s.source.quote ?? "?"));
      }
    }
  });
  it("ask questions with one right answer, resting on an Article that exists", () => {
    const asked = GUIDES.flatMap((g) => (g.questions ?? []).map((q) => ({ ...q, slug: g.slug })));
    for (const q of asked) {
      expect(new Set(q.options).size, q.ask).toBe(q.options.length);
      expect(q.options[q.answer], q.ask).toBeTruthy();
      expect(articles.has(q.article), q.ask).toBe(true);
      expect(q.why).toBeTruthy();
    }
    for (const g of GUIDES.filter((x) => x.kind === "lesson")) expect(g.questions?.length, g.slug).toBe(3);
    expect(new Set(asked.map((q) => q.answer)).size).toBeGreaterThan(2); // the right answer is not always in one place
  });
  it("leave out nothing that gets a reader into trouble", () => {
    const text = (slug: string) => { const g = GUIDES.find((x) => x.slug === slug)!; return [g.lead, ...g.steps.map((x) => x.text), ...(g.questions ?? []).map((q) => q.why)].join(" "); };
    expect(text("protest")).toMatch(/licence/);
    expect(text("protest")).toMatch(/preventive detention/);
    expect(text("contest")).toMatch(/property.*debts.*education/);
    expect(text("ethics")).toMatch(/Ministers/);
    expect(text("federalism")).toMatch(/panchayats and municipalities/);
  });
  it("keep a lesson under 200 words", () => {
    for (const g of GUIDES.filter((x) => x.kind === "lesson")) expect(words(g.lead) + g.steps.reduce((n, s) => n + words(s.title) + words(s.text), 0), g.slug).toBeLessThanOrEqual(200);
  });
  it("name no party and no repealed criminal law, and do not shout", () => {
    for (const p of ls.parties) if (p.name !== "Independent") expect(all).not.toContain(p.name);
    expect(all).not.toMatch(/\bBJP\b|\bINC\b|\bNDA\b|\bUPA\b|CrPC|\bIPC\b|Section 144|Penal Code|!/);
  });
});
