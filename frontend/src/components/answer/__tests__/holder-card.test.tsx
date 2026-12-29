import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { AnswerCard as Card, HolderBlock } from "@/types/answer-card";
import { AnswerCard } from "../AnswerCard";
import { RecordBlock } from "../blocks/RecordBlock";

const block: HolderBlock = { type: "holder", office: { id: "o1", title: "Chief Minister of Bihar" }, vacant: null, beta: false,
  holders: [{ name: "Asha Verma", slug: "p1-asha-verma", since: "2026-04-15", sinceApproximate: true, stale: true }] };
const card: Card = { slug: "s", question: "q", shortAnswer: "Asha Verma is the Chief Minister of Bihar.", why: "", citations: [], followUps: [], block,
  sources: [{ source: { id: "s", publisher: "Wikidata", url: "https://wikidata.org", licence: "CC0" }, sourceUpdated: "2026-12-20T00:00:00.000Z", lastChecked: "2026-12-25T00:00:00.000Z" }],
  provenance: { asOf: "2026-12-25", sources: ["Wikidata"], neutralityChecked: true } };
const render = (c: Card) => renderToStaticMarkup(<AnswerCard card={c} onFollowUp={() => {}} />);

describe("holder card (Story 12.2)", () => {
  it("shows the holder, start date, flags and both provenance dates; no empty Why", () => {
    const html = render(card);
    expect(html).toContain('href="/p/p1-asha-verma"');
    expect(html).toContain("Took office on 15 Apr 2026 (approximate)");
    expect(html).toContain("may be outdated");
    expect(html).toContain("source updated: 20 Dec 2026");
    expect(html).toContain("we checked: 25 Dec 2026");
    expect(html).not.toContain("<details");
    expect(html).not.toContain(">beta<");
  });
  it("shows a vacancy and the beta badge", () => {
    const html = render({ ...card, block: { ...block, holders: [], vacant: { since: "2026-10-01", stale: false }, beta: true } });
    expect(html).toContain("Vacant since 1 Oct 2026");
    expect(html).toContain(">beta<");
  });
  it("lists dated rows of a Person or place, and links to the rest (Story 12.3)", () => {
    const row = { label: "Chief Minister of Bihar", value: null, href: "/o/o1", from: "2026-04-15", fromApproximate: true, to: null, stale: false };
    const html = render({ ...card, block: { type: "record", kind: "person", id: "p1", title: "Asha Verma", href: "/p/p1-asha-verma", more: 2,
      rows: [row, { ...row, label: "Governor of Bihar", value: "Ravi Rao", from: "2019-05-23", fromApproximate: false, to: "2024-06-04" }] } });
    expect(html).toContain("Since 15 Apr 2026 (approximate)");
    expect(html).toContain("23 May 2019 to 4 Jun 2024");
    expect(html).toMatch(/Governor of Bihar<\/p>.*Ravi Rao<\/a>/);
    expect(html).toContain("2 more on the full page");
  });
  it("still renders a card stored before the new fields", () => {
    const old: Card = { ...card, sources: undefined, why: "Because.", block: { type: "stat", value: "543", unit: "seats", label: "Seats" } };
    expect(render(old)).toContain("Because.");
    expect(render(old)).not.toContain("we checked");
  });
});

it("a record row of a District Office has the beta label (Story 11.6)", () => {
  const row = { label: "Office", value: null, href: "/o/o1", from: null, fromApproximate: false, to: null, stale: false };
  const html = renderToStaticMarkup(<RecordBlock block={{ type: "record", kind: "person", id: "p", title: "P", href: "/p/p", more: 0, rows: [{ ...row, beta: true }, row] }} />);
  expect(html.match(/>beta</g)).toHaveLength(1);
});

it("a citation chip opens its text in place: a closed disclosure at first", () => {
  const html = render({ ...card, citations: [{ ref: "324", label: "Art. 324", text: "The superintendence of elections", source: "Constitution of India" }] });
  expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>Art. 324<\/button>/);
  expect(html).not.toContain("superintendence");
});
