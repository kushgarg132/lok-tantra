import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { PersonView } from "@/types/views/person";
import { formatDate, ordinal } from "../format";
import { PersonTemplate } from "../PersonTemplate";

const provenance = { source: { id: "s", publisher: "Lok Sabha Secretariat", url: "https://sansad.in", licence: "licence not stated" }, sourceUpdated: null, lastChecked: "2026-12-16T00:00:00.000Z" };
const base: PersonView = {
  id: "p1", slug: "p1-asha-verma", name: { value: "Asha Verma", provenance }, aliases: [{ name: "आशा वर्मा", lang: "hi" }],
  dateOfBirth: null, lokSabhaTerms: null, photo: null, rank: null, tenures: [], partyHistory: [], candidacies: [], activity: [],
};
const tenure: PersonView["tenures"][number] = { id: "t", positionId: "pos1", title: "Member of Lok Sabha, Wayanad (Kerala)", institution: "Lok Sabha", layer: "PARLIAMENT", party: "Party A", termNo: 18,
  startDate: "2024-06-04", startDateApproximate: true, retiresOn: null, retirementAge: null, endDate: null, stale: true, provenance };
const render = (o: Partial<PersonView> = {}) => renderToStaticMarkup(<PersonTemplate person={{ ...base, ...o }} />);
const headings = (html: string) => Array.from(html.matchAll(/<h2[^>]*>([^<]+)/g)).map((m) => m[1]);
const ALL = ["Offices held", "Lok Sabhas sat in", "Party history", "Election results", "Affidavits", "Activity in the House"];

describe("PersonTemplate", () => {
  it("keeps every section when nothing is known, and says so", () => {
    const html = render();
    expect(headings(html)).toEqual(ALL);
    expect(html.match(/not available/g)!.length).toBeGreaterThanOrEqual(ALL.length + 1); // and the birth date
    expect(html).toContain('lang="hi"');
    expect(html).not.toContain("<img");
  });

  it("shows Source and check date on every Fact, without a control to open", () => {
    const html = render({
      rank: "PARLIAMENT", tenures: [tenure], dateOfBirth: { value: "1960-02-03", provenance }, lokSabhaTerms: { value: [18, 2], provenance },
      partyHistory: [{ id: "t", party: "Party A", from: "2024-06-04", fromApproximate: false, to: null, sources: [] }],
    });
    expect(html.match(/we checked: 16 Dec 2026/g)).toHaveLength(4); // name, birth date, Office, Lok Sabhas
    expect(html).toContain("Source: not available"); // the party has none
    // The only control is "Report an error" (Story 13.5): provenance itself is never behind a tap.
    expect(html.replace(/<button[^>]*aria-label="Report an error: [^"]*"[^>]*>Report an error<\/button>/g, "")).not.toMatch(/<button|<details/);
    expect(html).toContain("4 Jun 2024 (approximate) – present · Party A · 18th Lok Sabha");
    expect(html).toContain("18th, 2nd");
    expect(html).toContain('href="/o/pos1"'); // Story 9.11: each Office links to its page
    expect(html).toContain("may be outdated");
    expect(html).not.toContain(">beta<");
  });

  it("one layout per rank: the party changes nothing but its name", () => {
    const of = (party: string) => render({ rank: "PARLIAMENT", tenures: [{ ...tenure, party }] }).replaceAll(party, "X");
    expect(of("Party A")).toBe(of("Party B"));
    const district = render({ rank: "DISTRICT", tenures: [{ ...tenure, layer: "DISTRICT", stale: false }] });
    expect(headings(district)).toEqual(["Offices held"]);
    expect(district).toContain(">beta<");
  });

  it("opens with the office held now and since when; without one, the last on record; without any, nothing", () => {
    const top = (o: Partial<PersonView>) => { const h = render(o); return h.slice(0, h.indexOf("<h2")).replace(/<[^>]*>/g, " ").replace(/\s+/g, " "); };
    const past = { ...tenure, id: "t0", title: "Governor of Kerala", startDate: "2014-01-02", endDate: "2019-05-06", stale: false };
    expect(top({ tenures: [tenure, past] })).toContain("Member of Lok Sabha, Wayanad (Kerala) , since 4 Jun 2024 (approximate) may be outdated");
    expect(top({ tenures: [tenure, past] })).not.toContain("Governor of Kerala");
    const one = top({ tenures: [tenure] });
    expect(one.indexOf("Source:")).toBeLessThan(one.indexOf("Member of Lok Sabha")); // the name's Source stands with the name, not under the office
    expect(top({ tenures: [tenure, { ...tenure, id: "t2", title: "Prime Minister of India" }] })).toContain("Prime Minister of India");
    expect(top({ tenures: [past] })).toContain("Last office on our record: Governor of Kerala , until 6 May 2019");
    expect(top({})).not.toMatch(/office/i);
    expect(top({ tenures: [tenure] })).not.toContain("Party A"); // the party stands with the office below, the same for everybody
  });

  it("a photo carries its author and licence", () => {
    const html = render({ photo: { small: "/api/media/photo/s.webp", large: "/api/media/photo/l.webp", licence: "CC BY-SA 4.0", author: "A. Photographer", page: "https://commons.wikimedia.org/wiki/File:A.jpg" } });
    expect(html).toContain('src="/api/media/photo/l.webp"');
    expect(html).toMatch(/A\. Photographer, <a href="https:\/\/commons\.wikimedia\.org\/wiki\/File:A\.jpg"[^>]*>CC BY-SA 4\.0/);
  });

  it("a joined party spell lists each Source; a stored javascript: address is never a link", () => {
    const other = { ...provenance, source: { ...provenance.source, id: "s2", publisher: "Rajya Sabha Secretariat", url: "javascript:alert(1)" } };
    const html = render({ partyHistory: [{ id: "x", party: "Party A", from: "2009-06-01", fromApproximate: false, to: null, sources: [provenance, other] }] });
    expect(html).toContain("Lok Sabha Secretariat");
    expect(html).toContain("Rajya Sabha Secretariat");
    expect(html).not.toContain("javascript:");
  });
});

it("formats dates and ordinals", () => {
  expect(formatDate("2024-06-04")).toBe("4 Jun 2024");
  expect([1, 2, 3, 4, 11, 12, 13, 18, 21, 22].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "18th", "21st", "22nd"]);
});

describe("activity (Story 8.16)", () => {
  const section = (html: string) => html.slice(html.indexOf("Activity in the House"));
  const activity: PersonView["activity"] = [{ legislature: "LS-18", session: "term", periodFrom: "2024-06-24", periodTo: "2026-12-03", provenance, figures: [
    { id: "ATTENDANCE_PCT", kind: "ATTENDANCE_PCT", value: 75.4, note: null }, { id: "QUESTIONS", kind: "QUESTIONS", value: 0, note: null },
    { id: "DEBATES", kind: "DEBATES", value: null, note: "MINISTER" }, { id: "PRIVATE_MEMBER_BILLS", kind: "PRIVATE_MEMBER_BILLS", value: null, note: "NOT_REPORTED" },
  ] }];

  it("shows each figure with its Source; a zero is a zero, a figure not reported says why", () => {
    const html = section(render({ rank: "PARLIAMENT", tenures: [tenure], activity }));
    expect(html).toContain(`18th Lok Sabha, ${formatDate("2024-06-24")} to ${formatDate("2026-12-03")}`);
    expect(html).toMatch(/Attendance<\/dt><dd[^>]*>75.4%/);
    expect(html).toMatch(/Questions asked<\/dt><dd[^>]*>0</);
    expect(html).toMatch(/Debates joined<\/dt><dd[^>]*>not reported: a minister/);
    expect(html).toMatch(/Private member&#x27;s bills<\/dt><dd[^>]*>not reported</);
    expect(html).toContain("Lok Sabha Secretariat");
  });

  it("a figure hidden by an admin reads not available, not as the Source's not reported", () => {
    const hidden: PersonView["activity"] = [{ ...activity[0], figures: [{ id: "q", kind: "QUESTIONS", value: null, note: null }] }];
    expect(section(render({ rank: "PARLIAMENT", tenures: [tenure], activity: hidden }))).toMatch(/Questions asked<\/dt><dd[^>]*>not available</);
  });

  it("a House without a feed says not published; a member of the 18th Lok Sabha without figures says not available", () => {
    expect(section(render({ rank: "PARLIAMENT", tenures: [{ ...tenure, institution: "Rajya Sabha" }] }))).toContain("not published by this legislature");
    expect(section(render({ rank: "PARLIAMENT", tenures: [{ ...tenure, endDate: "2019-05-24", startDate: "2014-06-01", termNo: 16 }] }))).toContain("not published by this legislature");
    // The 17th Lok Sabha sat until 5 June 2024, after the 18th's election: its members are not members of the 18th.
    expect(section(render({ rank: "PARLIAMENT", tenures: [{ ...tenure, endDate: "2024-06-05", startDate: "2019-06-17", termNo: 17 }] }))).toContain("not published by this legislature");
    const ls18 = section(render({ rank: "PARLIAMENT", tenures: [tenure] }));
    expect(ls18).toContain("not available");
    expect(ls18).not.toContain("not published");
  });
});
