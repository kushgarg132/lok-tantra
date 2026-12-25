import { describe, it, expect } from "vitest";
import { checkCard, checkText, chunkFacts, type CheckFacts } from "../check";
import type { KnowledgeChunk } from "@/types/rag";

const chunk = (id: string, title: string, content: string, articleRefs: string[] = []): KnowledgeChunk =>
  ({ id, title, content, articleRefs, category: "constitutional", keywords: [], confidence: "high" });

const chunks = [
  chunk("c1", "Adoption of the Constitution",
    "The Constitution of India was adopted on 26 November 1949 and came into force on 26 January 1950. " +
    "Dr. B.R. Ambedkar chaired the Drafting Committee. It originally had 395 articles and 8 Schedules."),
  chunk("c75", "Article 75", "The Prime Minister shall be appointed by the President.", ["75"]),
  chunk("c3", "Election spending", "The limit for a Lok Sabha candidate is Rs 95,00,000 in larger States, " +
    "and the 2024 general election had 96.8 crore registered electors.", []),
];

// A 12.2-style holder row: free text plus the person's names and aliases.
const facts: CheckFacts = {
  texts: [...chunkFacts(chunks).texts, "Chief Minister of Bihar, from 2025-11-20, source updated 2025-11-21"],
  names: ["Nitish Kumar", "नीतीश कुमार", "Nitish Babu"],
};

const accept: [string, string][] = [
  ["ISO date in source", "It came into force on 1950-01-26."],
  ["day month year", "It came into force on 26 January 1950."],
  ["ordinal and of", "It was adopted on the 26th of November, 1949."],
  ["US order", "It came into force on January 26, 1950."],
  ["abbreviated month", "It was adopted on 26 Nov 1949."],
  ["Indian numeric date", "It came into force on 26/01/1950."],
  ["dotted numeric date", "It was adopted on 26.11.1949."],
  ["month and year", "It came into force in January 1950."],
  ["bare year of a sourced date", "It came into force in 1950."],
  ["holder ISO start", "He took office on 20 November 2025."],
  ["count from source", "The original text had 395 articles."],
  ["Indian grouping", "The limit is Rs 95,00,000."],
  ["western grouping", "The limit is Rs 9,500,000."],
  ["lakh", "The limit is 95 lakh rupees."],
  ["crore with decimals", "There were 96.8 crore electors."],
  ["crore as digits", "There were 968,000,000 electors."],
  ["article number", "Under Article 75, the President appoints the Prime Minister."],
  ["name with initials and honorific", "Dr. B.R. Ambedkar chaired the Drafting Committee."],
  ["name mid sentence", "The committee was chaired by Ambedkar."],
  ["holder name", "The Chief Minister of Bihar is Nitish Kumar."],
  ["alias", "He is often called Nitish Babu."],
  ["generic civic words only", "The Supreme Court of India and the Lok Sabha are Union bodies."],
  ["office words around a name", "Bihar Chief Minister Nitish Kumar took office in November 2025."],
  ["plain sentence starter", "Originally it had 8 Schedules."],
  ["plain word at the start of a new line", "Article 75\nThe PM is appointed by the President."],
  ["no claims", "the president appoints the prime minister."],
];

const reject: [string, string, string][] = [
  ["wrong day", "It came into force on 25 January 1950.", "1950-01-25"],
  ["wrong year", "It came into force on 26 January 1951.", "1951-01-26"],
  ["wrong ISO date", "He took office on 2025-11-22.", "2025-11-22"],
  ["unsourced month", "It came into force in February 1950.", "1950-02"],
  ["unsourced year", "It came into force in 1952.", "1952"],
  ["US order wrong", "It was adopted on November 25, 1949.", "1949-11-25"],
  ["numeric date wrong", "It was adopted on 25/11/1949.", "1949-11-25"],
  ["wrong count", "The original text had 448 articles.", "448"],
  ["wrong lakh", "The limit is 70 lakh rupees.", "7000000"],
  ["wrong crore", "There were 97 crore electors.", "970000000"],
  ["Indian grouping wrong", "The limit is Rs 75,00,000.", "7500000"],
  ["unsourced article", "Under Article 356, the President may act.", "356"],
  ["unsourced number in words context", "Parliament has 543 seats.", "543"],
  ["unsourced name mid sentence", "The committee was chaired by Jawaharlal Nehru.", "Jawaharlal Nehru"],
  ["unsourced name at sentence start", "Rajendra Prasad signed it.", "Rajendra Prasad"],
  ["single unsourced name at start", "Nehru signed it.", "Nehru"],
  ["wrong holder", "The Chief Minister of Bihar is Tejashwi Yadav.", "Tejashwi Yadav"],
  ["name with wrong first name", "The Chief Minister is Rahul Kumar.", "Rahul Kumar"],
  ["office words around a wrong name", "Prime Minister Narendra Modi appoints ministers.", "Prime Minister Narendra Modi"],
  ["unsourced name after honorific", "It was drafted under Shri Patel.", "Shri Patel"],
  ["unsourced initials", "It was signed by K.M. Munshi.", "K.M. Munshi"],
  ["unsourced place", "The CM of Gujarat is Nitish Kumar.", "Gujarat"],
  ["unsourced decimal", "Turnout was 65.8 per cent.", "65.8"],
];

describe("checkText", () => {
  it.each(accept)("accepts: %s", (_, text) => {
    expect(checkText(text, facts)).toEqual({ ok: true });
  });

  it.each(reject)("rejects: %s", (_, text, bad) => {
    const r = checkText(text, facts);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.unsourced).toContain(bad);
  });

  it("has at least 20 accept and 20 reject cases (AC 2)", () => {
    expect(accept.length).toBeGreaterThanOrEqual(20);
    expect(reject.length).toBeGreaterThanOrEqual(20);
  });
});

describe("checkCard", () => {
  const card = { shortAnswer: "The President.", why: "Article 75 says so.",
    block: { type: "article" as const, ref: "Art. 75", quote: "The Prime Minister shall be appointed by the President.", highlight: "" } };

  it("passes a card built from its chunks", () => {
    expect(checkCard(card, chunkFacts(chunks))).toEqual({ ok: true });
  });

  it("checks block values: a timeline date and a stat number", () => {
    const timeline = { ...card, block: { type: "timeline" as const, events: [
      { date: "1949-11-26", label: "Adopted" }, { date: "1950-01-27", label: "In force" }] } };
    expect(checkCard(timeline, chunkFacts(chunks))).toEqual({ ok: false, unsourced: ["1950-01-27"] });
    const stat = { ...card, block: { type: "stat" as const, value: "400", unit: "articles", label: "Articles at adoption" } };
    expect(checkCard(stat, chunkFacts(chunks))).toEqual({ ok: false, unsourced: ["400"] });
  });

  it("a relation node naming someone not in the facts fails", () => {
    const rel = { ...card, block: { type: "relation" as const, edges: [], nodes: [
      { id: "a", label: "President", kind: "office" as const },
      { id: "b", label: "Prime Minister", kind: "office" as const },
      { id: "c", label: "Indira Gandhi", kind: "person" as const }] } };
    expect(checkCard(rel, chunkFacts(chunks))).toEqual({ ok: false, unsourced: ["Indira Gandhi"] });
  });
});
