import { describe, it, expect } from "vitest";
import { articleReference, chipText, chunks, citationProvenance, referenceList } from "@/components/power-explorer/citation-model";

describe("citation model (Story 1.6)", () => {
  it("articleReference keeps the sub-clause the basis gives that article", () => {
    expect(articleReference("75", "Art. 75(1)")).toBe("Article 75(1)");
    expect(articleReference("75", "Art. 75(1)(a)")).toBe("Article 75(1)(a)");
    expect(articleReference("74", "Art. 74-75(3)")).toBe("Article 74");
    expect(articleReference("75", "Art. 74-75(3)")).toBe("Article 75(3)");
    expect(articleReference("5", "Art. 75(1)")).toBe("Article 5"); // "5" inside "75" is not article 5
    expect(articleReference("52", null)).toBe("Article 52");
    expect(articleReference("75", "Art. 75, 75(2)")).toBe("Article 75"); // cited whole: not narrowed
  });
  it("chipText and referenceList", () => {
    expect(chipText(["75"])).toBe("Art. 75");
    expect(chipText(["74", "75"])).toBe("Art. 74 +1");
    expect(referenceList(["75"], "Art. 75(1)")).toBe("Article 75(1)");
    expect(referenceList(["74", "75", "78"], "Arts. 74, 75 and 78")).toBe("Articles 74, 75 and 78");
  });
  it("provenance names the Constitution as the source (AC 8)", () => {
    expect(citationProvenance("2026-12-15")).toBe("Power Graph · 2026-12-15 · Source: Constitution of India");
  });
});

describe("chunks (articles route takes 10 per request)", () => {
  it("splits 11 into 10 + 1 and keeps order", () => {
    const eleven = Array.from({ length: 11 }, (_, i) => String(52 + i));
    expect(chunks(eleven, 10)).toEqual([eleven.slice(0, 10), ["62"]]);
    expect(chunks([], 10)).toEqual([]);
  });
});
