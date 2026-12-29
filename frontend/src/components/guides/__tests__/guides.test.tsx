import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GUIDES } from "@/data/guides";
import GuidePage, { dynamicParams, generateStaticParams } from "@/app/guides/[slug]/page";
import { GuideList } from "../GuideList";
import { Guide } from "../Guide";
import { Result } from "../Questions";

const words = (h: string) => h.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const guide = (slug: string) => GUIDES.find((g) => g.slug === slug)!;
const page = (slug: string) => renderToStaticMarkup(<Guide guide={guide(slug)} />);

describe("the list", () => {
  const html = renderToStaticMarkup(<GuideList guides={GUIDES} />);
  it("groups the guides, and links to each once", () => {
    expect(Array.from(html.matchAll(/<h2[^>]*>([^<]*)</g), (m) => m[1])).toEqual(["Do something", "How it works", "Learn the basics"]);
    for (const g of GUIDES) expect(html.split(`href="/guides/${g.slug}"`), g.slug).toHaveLength(2);
    expect(html.indexOf("/guides/contest")).toBeLessThan(html.indexOf("How it works"));
    expect(html.indexOf("/guides/amendment")).toBeLessThan(html.indexOf("Learn the basics"));
  });
});

describe("a guide", () => {
  it("numbers its steps in an ordered list, each with its source", () => {
    const html = page("rti"), w = words(html);
    expect(html).toContain("<ol");
    guide("rti").steps.forEach((s, i) => expect(w).toContain(`${i + 1} ${s.title} ${s.text} Source: ${s.source.label}`));
  });
  it("shows the time and cost when we have them, and no empty line when we do not", () => {
    expect(words(page("rti"))).toMatch(/Time 30 days for an answer.*Cost A small fee/);
    expect(words(page("grievance"))).not.toContain("Cost");
    expect(page("pil")).not.toContain("<dl");
  });
  it("offers the letter to copy only where there is one", () => {
    expect(page("rti")).toContain("Copy the letter");
    expect(words(page("rti"))).toContain("Request for information under the Right to Information Act 2005");
    expect(page("vote")).not.toContain("Copy the letter");
  });
  it("asks its questions with buttons, and gives no answer away", () => {
    const html = page("emergency");
    for (const q of guide("emergency").questions!) {
      expect(words(html)).toContain(q.ask);
      expect(words(html)).not.toContain(words(q.why));
    }
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(9);
    expect(page("rti")).not.toContain("aria-pressed");
  });
  it("says if the choice is right, why, and where that is written", () => {
    const q = guide("emergency").questions![0];
    const right = words(renderToStaticMarkup(<Result q={q} chosen={q.answer} />)), wrong = words(renderToStaticMarkup(<Result q={q} chosen={1} />));
    expect(right).toContain(`Right. ${q.why}`);
    expect(wrong).toContain(`Not quite. The answer is: ${q.options[q.answer]}. ${q.why}`);
    expect(renderToStaticMarkup(<Result q={q} chosen={1} />)).toContain('href="/constitution?article=352"');
  });
});

describe("the address", () => {
  it("exists for each guide and for nothing else", async () => {
    expect(generateStaticParams().map((p) => p.slug)).toEqual(GUIDES.map((g) => g.slug));
    expect(dynamicParams).toBe(false);
    await expect(GuidePage({ params: Promise.resolve({ slug: "nothing" }) })).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
  });
});
