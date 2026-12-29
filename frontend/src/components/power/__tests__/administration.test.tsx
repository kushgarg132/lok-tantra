import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { LADDERS, SERVICES } from "@/data/administration";
import type { HierarchyNode, HierarchyView } from "@/types/views/hierarchy";
import { Administration, ministriesOf } from "../Administration";

const n = (id: string, name: string | null, office: string, ministries: string[]): HierarchyNode =>
  ({ id, name, office, ministries, slug: null, photo: null, since: "2024-06-09", sourceUrl: null, up: [] });
const view: HierarchyView = { chart: "union", title: "Union government", nodes: [
  n("president", "Droupadi Murmu", "President of India", []),
  n("pm", "Narendra Modi", "Prime Minister of India", ["Space", "All important policy issues"]),
  n("a", "Pralhad Joshi", "Union Cabinet Minister", ["Education"]),
  n("b", null, "Union Cabinet Minister", ["Defence"]),
  n("c", "Jitendra Singh", "Minister of State (Independent Charge)", ["Earth Sciences", "Space", "Prime Minister's Office"]),
  n("d", "Sukanta Majumdar", "Minister of State", ["Education", "Ports"]),
] };
const html = (v: HierarchyView | null = view) => renderToStaticMarkup(<Administration view={v} />);
const words = (h: string) => h.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

it("lists every ministry by name, with who heads it and who helps", () => {
  expect(ministriesOf(view)).toEqual([
    { name: "Defence", minister: null, helpers: [] },
    { name: "Earth Sciences", minister: "Jitendra Singh", helpers: [] },
    { name: "Education", minister: "Pralhad Joshi", helpers: ["Sukanta Majumdar"] },
    { name: "Ports", minister: null, helpers: ["Sukanta Majumdar"] },
    { name: "Prime Minister's Office", minister: "Narendra Modi", helpers: ["Jitendra Singh"] },
    { name: "Space", minister: "Narendra Modi", helpers: ["Jitendra Singh"] },
  ]);
  expect(words(html())).toMatch(/Defence No minister on our record/);
});
it("shows both ladders with a source for each step, and the three services", () => {
  const h = html(), w = words(h);
  for (const r of [...LADDERS.union, ...LADDERS.state]) { expect(h).toContain(`>${r.title}</h3>`); expect(w).toContain(r.source.label); }
  for (const s of SERVICES) { expect(w).toContain(`${s.name} (${s.short})`); expect(w).toContain(s.source.label); }
});
it("keeps the ladders when the backend is down", () => {
  const h = html(null);
  expect(h).toContain('role="alert"');
  expect(h).toContain(">District Magistrate</h3>");
  expect(h).not.toContain("No minister on our record");
});
it("marks its own tab, beside the three others", () => {
  const h = html();
  for (const p of ["/power", "/power/hierarchy", "/power/courts"]) expect(h).toContain(`href="${p}"`);
  expect(h).toMatch(/aria-current="page"[^>]*href="\/power\/administration"|href="\/power\/administration"[^>]*aria-current="page"/);
  expect(h.match(/aria-current=/g)).toHaveLength(1);
});
