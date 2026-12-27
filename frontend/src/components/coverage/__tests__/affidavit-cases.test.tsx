import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { CandidateList, PersonCandidacy } from "@/types/views/candidacy";
import type { PersonView } from "@/types/views/person";
import type { JurisdictionView } from "@/types/views/jurisdiction";
import { AffidavitCases } from "../AffidavitCases";
import { PersonTemplate } from "../PersonTemplate";
import { PlaceTemplate } from "../PlaceTemplate";

// Story 10.11: candidacies, affidavits and declared cases.
const LINE = "Declared in affidavit of 2022; later outcome not tracked by LokTantra";
const provenance = { source: { id: "s", publisher: "Election Office", url: "https://results.example", licence: "licence not stated" }, sourceUpdated: null, lastChecked: "2026-12-16T00:00:00.000Z" };
const cases = [{ id: "k1", text: "First matter as filed", sections: "Section 1", status: "Pending" }, { id: "k2", text: "Second matter as filed", sections: null, status: null }];
const lines = (declared: Parameters<typeof AffidavitCases>[0]["declared"], filingUrl: string | null = "https://filing.example/1") => renderToStaticMarkup(<AffidavitCases declared={declared} year={2022} filingUrl={filingUrl} />);

describe("AffidavitCases (UX-DR30)", () => {
  it("each case: the text, sections and status as filed, the fixed line and the filing link, in filing order", () => {
    const html = lines({ count: 2, cases });
    expect(html.split(LINE)).toHaveLength(3);
    expect(html.match(/href="https:\/\/filing\.example\/1"/g)).toHaveLength(2);
    expect(html.indexOf("First matter")).toBeLessThan(html.indexOf("Second matter"));
    expect(html).toMatch(/Status as filed<\/dt><dd[^>]*>Pending/);
    expect(html).toMatch(/Status as filed<\/dt><dd[^>]*><span[^>]*>not available/);
    expect(html).not.toMatch(/serious|text-(accent|danger|red|green)/i);
  });
  it("a case that is not shown: the declared count stays, and the page says how many have details", () => {
    expect(lines({ count: 2, cases: cases.slice(1) })).toContain("Details are available for 1 of 2.");
    expect(lines({ count: 2, cases })).not.toContain("Details are available");
  });
  it("0 declared, not known and no filing link read differently; a javascript: address is never a link", () => {
    expect(lines({ count: 0, cases: [] })).toContain("No criminal cases declared in the 2022 election affidavit");
    for (const html of [lines(null), lines({ count: 1, cases }, null)]) { expect(html).toContain("Declared criminal cases: not available"); expect(html).not.toContain("matter as filed"); }
    expect(lines({ count: 2, cases }, "javascript:alert(1)")).not.toContain("javascript:");
  });
});

const candidacy: PersonCandidacy = { id: "c1", election: { year: 2022, type: "assembly", kind: "general" }, constituency: { code: "AC-IN-KL-1", name: "Manjeshwar" }, party: "Party A", votes: 152310, voteShare: 48.25, result: "won", provenance,
  affidavit: { id: "a1", totalAssets: 12345678, totalLiabilities: 0, education: null, filingUrl: "https://filing.example/1", declaredCases: { count: 0, cases: [] }, provenance } };
const person: PersonView = { id: "p1", slug: "p1-asha-verma", name: { value: "Asha Verma", provenance }, aliases: [], dateOfBirth: null, lokSabhaTerms: null, photo: null, rank: null, tenures: [], partyHistory: [], candidacies: [], activity: [] };
const page = (candidacies: PersonCandidacy[]) => renderToStaticMarkup(<PersonTemplate person={{ ...person, candidacies }} />);

describe("PersonTemplate", () => {
  it("nothing on record: not available yet, never no cases", () => {
    const html = page([]);
    expect(html).toContain("Election results are not available yet.");
    expect(html).toContain("Affidavits are not available yet. This says nothing about what this person declared.");
    expect(html).not.toMatch(/no criminal cases/i);
  });
  it("votes, share, result and the affidavit's figures; a zero is a zero", () => {
    const html = page([candidacy]);
    expect(html).toMatch(/Assembly election 2022, <a [^>]*href="\/place\/AC-IN-KL-1"/);
    for (const [k, v] of [["Votes", "1,52,310"], ["Vote share", "48.25%"], ["Result", "Won"], ["Declared assets", "₹1,23,45,678"], ["Declared liabilities", "₹0"], ["Education", "not available"]]) expect(html).toMatch(new RegExp(`${k}</dt><dd[^>]*>${v}<`));
    expect(html).toContain("No criminal cases declared in the 2022 election affidavit");
  });
  it("an election without an affidavit says so, and says nothing about cases", () => {
    const html = page([{ ...candidacy, affidavit: null }]);
    expect(html).toContain("The affidavit for this election is not available yet.");
    expect(html).not.toMatch(/criminal cases/i);
  });
});

const list: CandidateList = { year: 2022, type: "assembly", kind: "bye", declared: false, candidates: [
  { id: "c1", person: { name: "Asha Verma", slug: "p1-asha-verma" }, party: "Party A", votes: 10, voteShare: null, result: "withdrawn", provenance }, { id: "c2", person: null, party: null, votes: null, voteShare: null, result: null, provenance }] };
const place = (candidates: CandidateList) => renderToStaticMarkup(<PlaceTemplate place={{ code: "AC-IN-KL-1", name: "Manjeshwar", kind: "AC", reservation: null, parent: null, children: [], leadership: [], government: [], constituenciesProvenance: null, lokSabha: [], rajyaSabha: [], assembly: [], candidates } as JurisdictionView} />);

it("the candidates of a seat: a result we have no word for stays as it is; one Source line, or one per row when they differ", () => {
  const html = place(list);
  expect(html).toContain("Assembly bye-election 2022");
  expect(html).toContain("The result is not declared yet.");
  expect(html).toContain('href="/p/p1-asha-verma"');
  expect(html).toContain("withdrawn");
  expect(html).not.toMatch(/Won|Lost|\bcases?\b/i);
  expect(html.match(/we checked/g)).toHaveLength(1);
  expect(place({ ...list, declared: true, candidates: [list.candidates[0], { ...list.candidates[1], provenance: null }] })).toMatch(/we checked[\s\S]*Source: not available/);
});
