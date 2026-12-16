import { describe, it, expect } from "vitest";
import { basisLabel, careerDate, careerNote, primaryBasis, headerFrom, keepProfile, mechanismLabel, nodeFor, profileProvenance, profileTarget, sectionsFor } from "@/components/power-explorer/profile-model";
import type { GraphNodeData } from "@/types/power-explorer";

const node = (over: Partial<GraphNodeData>): GraphNodeData => ({
  id: "x", type: "office", label: "X", state: "vacant",
  personId: null, occupantName: null, photoUrl: null, partyAbbreviation: null, partyTagSlot: null,
  positionId: null, constitutionalBasis: null, constitutionalArticles: [], constitutionalBasisText: null,
  tenureStartDate: null, tenureEndDate: null, tenureMechanism: null, startDateApproximate: null, establishedOn: null, abolishedOn: null,
  ...over,
});
const pm = node({
  id: "pos-pm", label: "Prime Minister", positionId: "pos-pm", state: "occupied",
  personId: "p-1", occupantName: "A. Person", photoUrl: "/media/a.jpg", partyAbbreviation: "ABC", partyTagSlot: 1,
});
const vacant = node({ id: "pos-dpm", label: "Deputy Prime Minister", positionId: "pos-dpm", state: "vacant" });
const parliament = node({ id: "inst-parl", type: "institution", label: "Parliament", state: "occupied" });

describe("profile model (Story 2.1)", () => {
  it("sectionsFor: fixed order, by kind only", () => {
    expect(sectionsFor("office")).toEqual(["powers"]);
    expect(sectionsFor("institution")).toEqual(["powers"]);
    expect(sectionsFor("person")).toEqual(["career", "powers", "accountability"]);
  });

  it("profileProvenance names the date and source", () => {
    expect(profileProvenance("Constitution of India", "2026-12-15")).toBe("Power Graph · 2026-12-15 · Source: Constitution of India");
    expect(profileProvenance(null, "2026-12-15")).toBe("Power Graph · 2026-12-15 · Source: loading");
  });

  it("headerFrom an occupied office: office glyph and a holder row", () => {
    expect(headerFrom(pm, "office")).toEqual({ title: "Prime Minister", glyph: "office", photoUrl: null, holder: { personId: "p-1", name: "A. Person" } });
  });
  it("headerFrom a vacant office and an institution: no holder", () => {
    expect(headerFrom(vacant, "office")).toEqual({ title: "Deputy Prime Minister", glyph: "office", photoUrl: null, holder: null });
    expect(headerFrom(parliament, "office")).toEqual({ title: "Parliament", glyph: "institution", photoUrl: null, holder: null });
  });
  it("headerFrom an office for its holder's person profile", () => {
    expect(headerFrom(pm, "person")).toEqual({ title: "A. Person", glyph: "person", photoUrl: "/media/a.jpg", holder: null });
  });
  it("same header shape whatever the party (no party branching)", () => {
    const other = { ...pm, partyAbbreviation: "XYZ", partyTagSlot: 5 };
    const none = { ...pm, partyAbbreviation: null, partyTagSlot: null };
    expect(headerFrom(other, "office")).toEqual(headerFrom(pm, "office"));
    expect(headerFrom(none, "person")).toEqual(headerFrom(pm, "person"));
  });

  it("profileTarget: office/institution by position or node id, person node by id", () => {
    expect(profileTarget(pm)).toEqual({ kind: "office", id: "pos-pm" });
    expect(profileTarget(parliament)).toEqual({ kind: "office", id: "inst-parl" });
    expect(profileTarget(node({ id: "p-9", type: "person", label: "B" }))).toEqual({ kind: "person", id: "p-9" });
  });

  it("nodeFor finds the profile's node, or null when it left the graph", () => {
    const nodes = [pm, vacant, parliament];
    expect(nodeFor({ kind: "office", id: "inst-parl" }, nodes)).toBe(parliament);
    expect(nodeFor({ kind: "person", id: "p-1" }, nodes)).toBe(pm);
    expect(nodeFor({ kind: "person", id: "p-2" }, nodes)).toBeNull();
    expect(nodeFor({ kind: "office", id: "gone" }, nodes)).toBeNull();
  });

  it("keepProfile: a Person stays across reloads, an Office only while its node is there", () => {
    expect(keepProfile({ kind: "person", id: "p-1" }, [])).toBe(true);
    expect(keepProfile({ kind: "office", id: "pos-pm" }, [pm])).toBe(true);
    expect(keepProfile({ kind: "office", id: "pos-pm" }, [vacant])).toBe(false);
  });
});

describe("career path (Story 2.2)", () => {
  it("mechanismLabel: known values, unknown capitalised, null not recorded", () => {
    expect(mechanismLabel("elected")).toBe("Elected");
    expect(mechanismLabel("appointed")).toBe("Appointed");
    expect(mechanismLabel("succeeded")).toBe("Succeeded");
    expect(mechanismLabel("reshuffled")).toBe("Portfolio change");
    expect(mechanismLabel(" Elected ")).toBe("Elected");
    expect(mechanismLabel("By_election")).toBe("By election");
    expect(mechanismLabel("  ")).toBe("Mechanism not recorded");
    expect(mechanismLabel("nominated")).toBe("Nominated");
    expect(mechanismLabel(null)).toBe("Mechanism not recorded");
    expect(mechanismLabel("")).toBe("Mechanism not recorded");
  });

  it("careerDate: exact start as is; year-only start at 31 Dec, or the end date when earlier", () => {
    const x = (startDate: string, endDate: string | null, startDateApproximate: boolean) => ({ startDate, endDate, startDateApproximate });
    expect(careerDate(x("1977-03-24", null, false))).toBe("1977-03-24");
    expect(careerDate(x("1977-01-01", null, true))).toBe("1977-12-31");
    expect(careerDate(x("1977-01-01", "1979-07-28", true))).toBe("1977-12-31");
    expect(careerDate(x("1977-01-01", "1977-06-30", true))).toBe("1977-06-30");
  });

  const one = (startDate: string, endDate: string | null) => [{ startDate, endDate }];
  it("careerNote: only for exactly one Tenure, active by inclusive ends", () => {
    expect(careerNote(one("2024-06-09", null), "2026-12-15")).toBe("Current and only recorded position.");
    expect(careerNote(one("2024-06-09", "2026-12-15"), "2026-12-15")).toBe("Current and only recorded position.");
    expect(careerNote(one("2026-12-15", null), "2026-12-15")).toBe("Current and only recorded position.");
    expect(careerNote(one("2024-06-09", "2026-12-14"), "2026-12-15")).toBe("Only recorded position.");
    expect(careerNote(one("2026-12-16", null), "2026-12-15")).toBe("Only recorded position.");
    expect(careerNote([], "2026-12-15")).toBeNull();
    expect(careerNote([...one("2020-01-01", "2021-01-01"), ...one("2022-01-01", null)], "2026-12-15")).toBeNull();
  });

  const power = (basis: "constitution" | "statute" | "convention") =>
    ({ text: "x", articles: basis === "constitution" ? ["75"] : [], basis, source: basis === "constitution" ? null : "y" });
  it("basisLabel: none for constitutional, explicit label otherwise", () => {
    expect(basisLabel("constitution")).toBeNull();
    expect(basisLabel("statute")).toBe("Statutory, not in the Constitution");
    expect(basisLabel("convention")).toBe("Convention, not codified");
  });
  it("primaryBasis: the whole basis, else the powers' basis, else the basis text, else null", () => {
    expect(primaryBasis({ constitutionalArticles: ["75"], constitutionalBasisText: "Art. 75(1)", powers: [] })).toBe("Article 75(1)");
    expect(primaryBasis({ constitutionalArticles: ["74", "75"], constitutionalBasisText: "Art. 74-75", powers: [] })).toBe("Articles 74 to 75");
    expect(primaryBasis({ constitutionalArticles: ["81", "82", "331"], constitutionalBasisText: "Art. 81-82, 331", powers: [] })).toBe("Articles 81 to 82, 331");
    expect(primaryBasis({ constitutionalArticles: ["243", "243O"], constitutionalBasisText: "Art. 243-243O (73rd Amendment)", powers: [] })).toBe("Articles 243 to 243O (73rd Amendment)");
    expect(primaryBasis({ constitutionalArticles: ["1", "395"], constitutionalBasisText: "Preamble, Art. 1-395", powers: [] })).toBe("Preamble, Articles 1 to 395");
    expect(primaryBasis({ constitutionalArticles: [], constitutionalBasisText: "Preamble", powers: [power("constitution")] })).toBe("Preamble");
    expect(primaryBasis({ constitutionalArticles: [], constitutionalBasisText: null, powers: [power("statute")] })).toBe("Statutory, not in the Constitution");
    expect(primaryBasis({ constitutionalArticles: [], constitutionalBasisText: null, powers: [] })).toBeNull();
  });
});
