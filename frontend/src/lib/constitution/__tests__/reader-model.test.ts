import { describe, expect, it } from "vitest";
import type { ConstitutionPartView } from "@/types/views/constitution";
import { matchArticles, neighbours, paragraphs, readerAt } from "../reader-model";

const a = (number: string, title = `Title ${number}`, repealed = false) => ({ number, title, repealed });
const parts: ConstitutionPartView[] = [
  { number: "III", name: "Fundamental Rights", articles: [a("21", "Protection of life and personal liberty"), a("21A", "Right to education"), a("22"), a("31", "Compulsory acquisition of property", true)] },
  { number: "V", name: "The Union", articles: [a("75")] },
  { number: "IX", name: "The Panchayats", articles: [a("243O")] },
];
const at = (article?: string | string[], show?: string) => readerAt(parts, { article, show });

describe("readerAt", () => {
  it("opens the Article the address names", () => {
    expect(at("75")).toEqual({ article: "75", show: null, notice: null });
    expect(at("21A").article).toBe("21A");
    expect(at("21a").article).toBe("21A");
    expect(at(["31", "75"]).article).toBe("31");
  });
  it("reads the ways people write an Article", () => {
    for (const s of ["Article 21A", "Art. 21A", " 21 A ", "21-A", "21A(1)"]) expect(at(s), s).toEqual({ article: "21A", show: null, notice: null });
    expect(at("243-O").article).toBe("243O");
  });
  it("opens at the start, with a notice only for an Article there is not", () => {
    expect(at()).toEqual({ article: "preamble", show: null, notice: null });
    expect(at("")).toEqual({ article: "preamble", show: null, notice: null });
    expect(at("preamble")).toEqual({ article: "preamble", show: null, notice: null });
    for (const s of ["999", "21B", "liberty", "<script>"]) expect(at(s), s).toEqual({ article: "preamble", show: null, notice: "unknown" });
  });
  it("opens a list, and an Article before a list", () => {
    expect(at(undefined, "cases").show).toBe("cases");
    expect(at(undefined, "nonsense").show).toBeNull();
    expect(at("75", "cases")).toEqual({ article: "75", show: null, notice: null });
  });
});

describe("neighbours", () => {
  it("follows the order of the Constitution, across Parts", () => {
    expect(neighbours(parts, "21A").map((x) => x?.number)).toEqual(["21", "22"]);
    expect(neighbours(parts, "31").map((x) => x?.number)).toEqual(["22", "75"]);
    expect(neighbours(parts, "21")[0]).toEqual({ number: "preamble", title: "" });
    expect(neighbours(parts, "preamble").map((x) => x?.number)).toEqual([undefined, "21"]);
    expect(neighbours(parts, "243O")[1]).toBeNull();
  });
});

describe("matchArticles", () => {
  it("finds by the start of a number, or by words of the title", () => {
    expect(matchArticles(parts, "21").map((x) => x.number)).toEqual(["21", "21A"]);
    expect(matchArticles(parts, "art 21a").map((x) => x.number)).toEqual(["21A"]);
    expect(matchArticles(parts, "liberty LIFE").map((x) => x.number)).toEqual(["21"]);
    expect(matchArticles(parts, "  ")).toEqual([]);
    expect(matchArticles(parts, "xyz")).toEqual([]);
  });
});

describe("paragraphs", () => {
  it("splits depth, mark and words", () => {
    expect(paragraphs("(1) All citizens—\n\t(a) to speak;\n\t(f) Omitted.\nProvided that x.")).toEqual([
      { depth: 0, mark: "(1)", text: "All citizens—", omitted: false },
      { depth: 1, mark: "(a)", text: "to speak;", omitted: false },
      { depth: 1, mark: "(f)", text: "Omitted.", omitted: true },
      { depth: 0, mark: "", text: "Provided that x.", omitted: false },
    ]);
    expect(paragraphs("(2)(a) There shall")[0]).toMatchObject({ mark: "(2)(a)", text: "There shall" });
  });
});
