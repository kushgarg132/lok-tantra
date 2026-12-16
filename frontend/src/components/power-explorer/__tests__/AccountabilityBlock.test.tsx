import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AccountabilityBlock } from "../AccountabilityBlock";
import { FULL, PARTIAL, MISSING } from "./accountability-fixtures";

const render = (d: typeof FULL) => renderToStaticMarkup(<AccountabilityBlock data={d} />);
const headings = (html: string) => Array.from(html.matchAll(/<h4[^>]*>([^<]*)<\/h4>/g), (m) => m[1]);
const sections = (html: string) => html.split("<section").slice(1);

describe("AccountabilityBlock", () => {
  const out = [FULL, PARTIAL, MISSING].map(render);

  it("renders the same three headings in the same order for every fixture", () => {
    for (const html of out) expect(headings(html)).toEqual(["Declared assets", "Criminal cases (declared)", "Election history"]);
  });

  it("each group ends in exactly one footer or not-available line", () => {
    for (const html of out) {
      for (const s of sections(html)) {
        const lines = (s.match(/Source: /g)?.length ?? 0) + (s.match(/Data not available from/g)?.length ?? 0);
        expect(lines).toBe(1);
      }
    }
  });

  it("figures sit in the data register; no colour coding by value", () => {
    expect(out[0]).toContain('<p class="font-mono tabular-nums text-sm text-ink">₹1,23,45,678 · Affidavit 2024</p>');
    for (const html of out) expect(html).not.toMatch(/(text|bg)-(red|green|rose|emerald|amber)/);
  });
});
