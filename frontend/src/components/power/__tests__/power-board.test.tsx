import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { OFFICE_CARDS } from "@/data/office-cards";
import type { PowerOffice, PowerView } from "@/types/views/power";
import type { PowerParams } from "@/lib/power/power-model";
import { PowerBoard } from "../PowerBoard";
import { OfficePanel } from "../OfficePanel";

const today = "2026-12-29";
const none: PowerParams = { office: null, on: null, notice: null };
const term = (id: string, name: string, startDate: string, over = {}) =>
  ({ id, name, photoUrl: null, party: null, startDate, startDateApproximate: false, endDate: null, sourceUrl: "https://example.gov.in/a", ...over });
const terms: Partial<Record<string, PowerOffice["terms"]>> = {
  president: [term("t1", "Droupadi Murmu", "2022-07-25")],
  "supreme-court": [term("t2", "Surya Kant", "2025-11-24")],
  "council-of-ministers": [term("t3", "Narendra Modi", "2014-05-26")],
};
const power = (text: string) => ({ text, articles: ["324"], basis: "constitution" as const, source: null });
const view: PowerView = {
  offices: OFFICE_CARDS.map((c) => ({ id: c.id, focusIds: [c.id], vacantSince: null, powers: c.id === "eci" ? ["P one.", "P two.", "P three.", "P four."].map(power) : [], terms: terms[c.id] ?? [] })),
  events: [{ date: "1947-08-15", displayDate: "15 August 1947", title: "Independence", description: "d" }],
};
const board = (initial: PowerParams, v: PowerView | null = view) => renderToStaticMarkup(<PowerBoard view={v} initial={initial} today={today} />);
const card = (html: string, id: string) => new RegExp(`<button[^>]*data-office="${id}".*?</button>`).exec(html)![0];

describe("PowerBoard", () => {
  it("shows twelve offices and 'Tap an office' with nothing dimmed", () => {
    const html = board(none);
    for (const c of OFFICE_CARDS) expect(card(html, c.id)).toContain(c.name);
    expect(html).toContain("Tap an office");
    expect(html).not.toContain("data-dim");
    expect(html).not.toContain('aria-pressed="true"');
    expect(card(html, "supreme-court")).toContain("Surya Kant, Chief Justice");
    expect(card(html, "council-of-ministers")).toContain("Led by Narendra Modi");
    expect(card(html, "upsc")).toContain("No holder on our record");
  });
  it("without holders (view null) still shows offices and links, and says holders could not be loaded", () => {
    const html = board({ ...none, office: "eci" }, null);
    expect(html).toContain("could not be loaded");
    expect(card(html, "president")).toContain("Appointed by");
    expect(html).not.toContain("No holder on our record");
  });
  it("an office chosen in the URL arrives selected, its links labelled, the rest dimmed", () => {
    const html = board({ ...none, office: "eci" });
    expect(card(html, "eci")).toContain('aria-pressed="true"');
    expect(card(html, "president")).toContain("Appointed by");
    expect(card(html, "upsc")).toContain("data-dim");
    expect(html).toContain("Election Commission selected, 1 linked office");
  });
  it("shows the notice for an unknown office", () => {
    expect(board({ ...none, notice: "unknown-office" })).toContain("We do not have that office");
    expect(board({ ...none, notice: "bad-date" })).toContain("We cannot show that date");
  });
  it("an office that did not exist yet says so", () =>
    expect(card(board({ ...none, on: "1948-01-01" }), "upsc")).toContain("Began 26 January 1950"));
  it("an event known only by its year is not shown as an exact day", () => {
    const v = { ...view, events: [...view.events, { date: "1985-01-15", displayDate: "1985", title: "Anti-Defection Law", description: "d" }] };
    expect(board({ ...none, on: "1985-01-15" }, v)).not.toContain("15 January 1985");
    expect(board({ ...none, on: "1985-01-15" }, v)).toContain('aria-valuetext="1985, Anti-Defection Law"');
    expect(board({ ...none, on: "1985-01-16" }, v)).toContain("16 January 1985"); // a date the reader chose
  });
});

describe("OfficePanel", () => {
  const panel = (id: "eci" | "president", date = today) =>
    renderToStaticMarkup(<OfficePanel id={id} office={view.offices.find((o) => o.id === id)} date={date} today={today} loaded onSelect={() => {}} />);
  it("gives who appoints, how they are removed, the term and each Article", () => {
    const html = panel("eci");
    for (const s of ["Appointed by", "President", "Article 324(2)", "How they can be removed", "How long they serve", "recommends the name"]) expect(html).toContain(s);
    expect(html).toContain('href="/constitution?article=324"');
    expect(html).toContain("No holder on our record");
    expect(html).toContain("P three.");
    expect(html).not.toContain("P four."); // behind "Show all"
    expect(html).toContain("Show all 4");
  });
  it("before the Constitution it shows no removal or term rule, and says why", () => {
    const html = panel("president", "1948-01-01");
    expect(html).not.toContain("How they can be removed");
    expect(html).toContain("The Constitution began on 26 January 1950");
    expect(panel("president")).not.toContain("The Constitution began");
  });
  it("names both Houses in one line, with the note once", () =>
    expect(panel("president").match(/vote, with the elected members of the State Assemblies/g)).toHaveLength(1));
  it("shows an approximate start as a year", () => {
    const html = renderToStaticMarkup(<OfficePanel id="president" office={{ ...view.offices[0], terms: [term("a", "A", "1998-01-01", { startDateApproximate: true })] }} date={today} today={today} loaded onSelect={() => {}} />);
    expect(html).toContain("Since about 1998");
  });
});
