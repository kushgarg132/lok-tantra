import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HierarchyNode, HierarchyView } from "@/types/views/hierarchy";

let search = "";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search) }));
import { HierarchyChart } from "../HierarchyChart";

const photo = { small: "/api/media/photo/s.webp", large: "/api/media/photo/l.webp", licence: "CC0", author: "A", page: "https://commons.wikimedia.org/wiki/File:A.jpg" };
const n = (id: string, name: string | null, office: string, up: HierarchyNode["up"] = [], over: Partial<HierarchyNode> = {}): HierarchyNode =>
  ({ id, name, office, ministries: [], slug: name && `${id}-slug`, photo: null, since: name && "2024-06-09", sourceUrl: name && "https://cabsec.gov.in/list", up, ...over });
const union: HierarchyView = { chart: "union", title: "Union government", nodes: [
  n("president", "Droupadi Murmu", "President of India"),
  n("pm", "Narendra Modi", "Prime Minister of India", [{ id: "president", link: "appointed-president", basis: "pm" }], { photo }),
  n("t1", "Pralhad Joshi", "Cabinet Minister", [{ id: "pm", link: "council-pm", basis: "council" }], { ministries: ["Education"] }),
  n("t2", "Jyotiraditya Scindia", "Cabinet Minister", [{ id: "pm", link: "council-pm", basis: "council" }], { ministries: ["Communications"] }),
  n("t3", "Sukanta Majumdar", "Minister of State", [{ id: "t2", link: "same-ministry", basis: "ministry" }, { id: "t1", link: "same-ministry", basis: "ministry" }]),
  n("upsc", null, "Chairman of the Union Public Service Commission", [{ id: "president", link: "appointed-president", basis: "upsc" }]),
] };
const html = (q = "", view: HierarchyView | null = union, profiles = false) => { search = q; return renderToStaticMarkup(<HierarchyChart view={view} chart="union" profiles={profiles} />); };
const button = (h: string, id: string) => new RegExp(`<button[^>]*data-node="${id}".*?</button>`).exec(h)?.[0] ?? "";
const words = (h: string) => h.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
beforeEach(() => { search = ""; });

describe("HierarchyChart", () => {
  it("puts the person in the middle, the chain above and the people under them below", () => {
    const h = html("at=pm");
    expect(h).toMatch(/<h2[^>]*>Narendra Modi<\/h2>/);
    expect(h).toContain('src="/api/media/photo/l.webp"');
    expect(words(button(h, "president"))).toContain("Droupadi Murmu, President of India, 2 below");
    expect(h).toContain("Appointed by the President");
    expect(h).toContain("Article 75(1)");
    expect(h).toContain("Since 9 June 2024");
    expect(words(/<h3.*?<\/h3>/.exec(h)![0])).toBe("In the Council headed by the Prime Minister 2");
    expect(words(button(h, "t1"))).toContain("Pralhad Joshi, Cabinet Minister, 1 below");
    expect(words(button(h, "t1"))).toContain("Education");
  });
  it("opens at the top without a chain, and says so for an unknown person", () => {
    expect(html()).toMatch(/<h2[^>]*>Droupadi Murmu<\/h2>/);
    expect(html("at=gone")).toContain("not in this chart");
    expect(html()).not.toContain("not in this chart");
  });
  it("somebody under two ministers names the other one too", () => {
    const h = html("at=t3&via=t1");
    expect(words(h)).toContain("Pralhad Joshi, Cabinet Minister");
    expect(words(h)).toContain("Also under Jyotiraditya Scindia");
    expect(h).toContain("Nobody below on our record");
  });
  it("an office without a holder on record keeps its place", () => {
    expect(words(button(html(), "upsc"))).toBe("Chairman of the Union Public Service Commission, No holder on our record");
    expect(html("at=upsc")).toMatch(/<h2[^>]*>Chairman of the Union Public Service Commission<\/h2>/);
  });
  it("links to the profile only when the people pages are public", () => {
    expect(html("at=pm")).not.toContain("/p/pm-slug");
    expect(html("at=pm", union, true)).toContain('href="/p/pm-slug"');
  });
  it("the head of a State leads to its chart, a Collector to the District's page; a closed District gate is said", () => {
    const india: HierarchyView = { chart: "india", title: "All India", nodes: [...union.nodes,
      n("state.IN-RJ.governor", "A Governor", "Governor of Rajasthan", [{ id: "president", link: "appointed-president", basis: "governor" }], { place: { code: "IN-RJ", name: "Rajasthan" } })] };
    search = "chart=india&at=state.IN-RJ.governor";
    const h = renderToStaticMarkup(<HierarchyChart view={india} chart="india" profiles={false} states />);
    expect(h).toContain('href="/power/hierarchy?chart=state&amp;code=IN-RJ&amp;at=governor"');
    expect(words(h)).toContain("All India");
    expect(h).not.toContain(">Union government<");
    const state: HierarchyView = { chart: "state", title: "Rajasthan", districtsGated: true, nodes: [n("governor", "A Governor", "Governor of Rajasthan"),
      n("district.LGD-1.collector", null, "Collector, Ajmer", [{ id: "governor", link: "district-head", basis: "state-officers" }], { place: { code: "LGD-1", name: "Ajmer" } })] };
    search = "chart=state&code=IN-RJ&at=district.LGD-1.collector";
    const s = renderToStaticMarkup(<HierarchyChart view={state} chart="state" profiles={false} states />);
    expect(s).toContain('href="/place/LGD-1"');
    expect(words(s)).toContain("District officers are not named here yet");
  });
  it("without data says so and points to the Power board", () => {
    const h = html("", null);
    expect(h).toContain("could not be loaded");
    expect(h).toContain('href="/power"');
  });
});
