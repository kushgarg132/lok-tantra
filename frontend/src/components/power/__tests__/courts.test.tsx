import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { COURT_AREAS, COURT_STEPS, HIGH_COURTS, STATE_NAMES, WRITS } from "@/data/courts";
import type { CourtsView } from "@/types/views/courts";
import { Courts } from "../Courts";
import { findCourts } from "../HighCourtFinder";

const view: CourtsView = {
  supreme: { name: "Surya Kant", photo: null, since: "2025-11-24", sourceUrl: "https://www.sci.gov.in" },
  high: [{ key: "hc.delhi", chief: { name: "Chief Delhi", photo: null, since: "2025-01-21", sourceUrl: "https://court.example" }, judges: 48 }],
};
const html = (v: CourtsView | null = view) => renderToStaticMarkup(<Courts view={v} />);
const words = (h: string) => h.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

describe("Courts", () => {
  it("shows the steps from the lowest court up, each with its source", () => {
    const h = html();
    const at = COURT_STEPS.map((s) => h.indexOf(`>${s.title}</h3>`));
    expect(at.every((i) => i > 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    for (const s of COURT_STEPS) expect(words(h).replace(/&amp;/g, "&")).toContain(s.source.label);
    for (const w of WRITS) expect(h).toContain(w.name);
    // One source may serve several orders, but none may go unnamed.
    for (const w of WRITS) expect(h).toContain(`href="${w.source.url}"`);
  });
  it("has a row for every High Court, with its posts, its Chief Justice or a plain gap", () => {
    const h = html();
    expect(h.match(/data-court=/g)).toHaveLength(25);
    const row = (key: string) => words(new RegExp(`<li[^>]*data-court="${key}".*?</li>`).exec(h)![0]);
    expect(row("hc.delhi")).toMatch(/Delhi High Court.*Chief Delhi.*21 January 2025.*60.*48 judges on our record/);
    expect(row("hc.patna")).toContain("No Chief Justice on our record");
    expect(row("hc.patna")).not.toContain("judges on our record");
  });
  it("links to the chart of courts and the cases", () => {
    expect(html()).toContain('href="/power/hierarchy?chart=courts"');
    expect(html()).toContain('href="/constitution?show=cases"');
  });
  it("names the source of the seats and areas", () => expect(html(null)).toContain(COURT_AREAS.url));
  it("keeps the courts when the backend is down, without saying a post is empty", () => {
    const h = html(null);
    expect(h).toContain('role="alert"');
    expect(h.match(/data-court=/g)).toHaveLength(25);
    expect(words(h)).not.toContain("No Chief Justice on our record");
  });
});

describe("findCourts", () => {
  it("finds a court by name, seat or any State under it", () => {
    for (const h of HIGH_COURTS) for (const q of [h.name, h.seat, ...h.states.map((s) => STATE_NAMES[s])]) expect(findCourts(q), q).toContain(h);
    expect(findCourts("  goa ").map((h) => h.key)).toEqual(["hc.bombay"]);
    expect(findCourts("jammu and kashmir").map((h) => h.key)).toEqual(["hc.jammu-kashmir-ladakh"]);
    expect(findCourts("")).toHaveLength(25);
    expect(findCourts("atlantis")).toEqual([]);
    expect(findCourts("Odisha High Court").map((h) => h.key)).toEqual(["hc.orissa"]);
    expect(findCourts("Mumbai high court").map((h) => h.key)).toEqual(["hc.bombay"]);
    expect(findCourts("high court")).toHaveLength(25);
    for (const q of ["दिल्ली", "110001"]) expect(findCourts(q), q).toEqual([]);
  });
});
