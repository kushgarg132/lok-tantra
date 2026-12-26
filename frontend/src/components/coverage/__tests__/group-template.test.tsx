import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GroupRow, GroupView } from "@/types/views/group";
import { TableBlock } from "@/components/answer/blocks/TableBlock";
import { columnsOf } from "../GroupTable";
import { GroupTemplate } from "../GroupTemplate";

const provenance = { source: { id: "s", publisher: "Digital Sansad", url: "https://sansad.in", licence: "open" }, sourceUpdated: null, lastChecked: "2026-12-25T00:00:00.000Z" };
const row = (o: Partial<GroupRow> = {}): GroupRow => ({ id: "t1", office: { id: "o1", title: "Member of Lok Sabha, Gaya (Bihar)" }, place: { code: "PC-IN-BR-1", name: "Gaya", parent: "Bihar" }, vacancy: null, assets: null, attendance: null,
  holder: { tenureId: "t1", person: { id: "p", name: "Asha Verma", slug: "p-asha" }, party: "A Party", startDate: "2024-06-04", startDateApproximate: true, endDate: null, portfolios: [], stale: false, provenance }, ...o });
const group = (o: Partial<GroupView> = {}): GroupView => ({ kind: "mps", id: "IN-BR", title: "Members of Parliament from Bihar", order: "name", sort: null, sortKeys: ["name", "party", "constituency", "tenure"], held: 1, missing: [], total: 120, limit: 50, offset: 50,
  data: [row(), row({ id: "s2", holder: null }), row({ id: "s3", holder: null, vacancy: { since: "2026-10-01", stale: false, provenance } })], ...o });
const html = (o?: Partial<GroupView>) => renderToStaticMarkup(<GroupTemplate group={group(o)} />);

describe("GroupTemplate (Story 12.8)", () => {
  it("names the order, links Persons and places with their Source, and tells vacant from not available", () => {
    const h = html();
    expect(h).toContain("In alphabetical order of name."); expect(h).toContain('href="/p/p-asha"'); expect(h).toContain('href="/place/PC-IN-BR-1"');
    expect(h).toContain("4 Jun 2024</span> (approximate)");
    expect(h).toMatch(/<a (?=[^>]*aria-current="true")[^>]*href="\/groups\/mps\/IN-BR\?sort=-name"/); // the default order is by name expect(h).toContain("we checked: 25 Dec 2026"); expect(h).toContain("not available"); expect(h).toContain("Vacant since 1 Oct 2026");
    expect(h).toContain("Declared assets: not available yet.");
  });
  it("sort and page are links that keep each other; a second press turns the order round", () => {
    const h = html({ sort: "-tenure" });
    expect(h).toContain('href="/groups/mps/IN-BR?sort=tenure"'); expect(h).toContain("(longest first)");
    expect(h).toContain('href="/groups/mps/IN-BR?sort=-tenure&amp;offset=100"'); expect(h).toContain('href="/groups/mps/IN-BR?sort=-tenure"');
    expect(h).toContain('aria-sort="ascending"'); // the date column: earliest first
    expect(h).toContain("51 to 53 of 120");
    expect(h).toContain('href="/api/groups/mps/IN-BR.csv?sort=-tenure"'); // the file has the order of the page
  });
  it("a council names what is missing instead of counting it", () => {
    const h = html({ kind: "council", id: "IN-BR", order: "protocol", held: 1, total: 2, missing: ["Minister, Government of Bihar"] });
    expect(h).toContain("1 on record. Not available: Minister, Government of Bihar."); expect(h).not.toContain("1 of 2");
  });
  it("P6: no column or sort for declared cases, in any group", () => {
    const keys = ["name", "party", "constituency", "tenure", "assets", "attendance"] as const;
    for (const kind of ["council", "offices", "mps", "party"] as const) expect(columnsOf(kind, keys).map((c) => c.id + c.label).join()).not.toMatch(/case|criminal/i);
  });
  it("the Answer Card shows the first rows and links to the rest", () => {
    const h = renderToStaticMarkup(<TableBlock block={{ type: "table", kind: "mps", id: "IN-BR", title: "T", href: "/groups/mps/IN-BR", order: "name", rows: [row()], total: 56 }} />);
    expect(h).toContain("55 more on the full page"); expect(h).toContain("Asha Verma"); expect(h).not.toContain("Digital Sansad");
  });
});
