import { describe, it, expect } from "vitest";
import { extKey, lookalikes, matchPerson, normalizeName, trigramSimilarity, type PersonRow } from "../match";

const row = (id: string, name: string, extra: Partial<PersonRow> = {}): PersonRow =>
  ({ id, name, dateOfBirth: null, stateCode: null, constituency: null, ...extra });
const people = [
  row("p1", "Narendra Modi", { dateOfBirth: new Date("1950-09-17"), stateCode: "GJ", constituency: "Varanasi" }),
  row("p2", "Rahul Gandhi", { stateCode: "KL", constituency: "Wayanad" }),
  row("p3", "Amit Shah", { stateCode: "GJ" }),
  row("p4", "Amit Shah", { stateCode: "MH" }),
  row("p5", "Droupadi Murmu"),
];
const none = new Map<string, string>();

describe("normalizeName", () => {
  it("lowercases, strips honorifics, accents and punctuation, collapses spaces", () => {
    expect(normalizeName("Shri  Narendra   Modi")).toBe("narendra modi");
    expect(normalizeName("Dr. Manmohan Singh")).toBe("manmohan singh");
    expect(normalizeName("Smt. Droupadi Murmu")).toBe("droupadi murmu");
    expect(normalizeName("Late Shri A.B. Vajpayee")).toBe("a b vajpayee");
    expect(normalizeName("José")).toBe("jose");
    expect(normalizeName("श्री नरेन्द्र मोदी")).toBe("श्री नरेन्द्र मोदी"); // Indic letters and vowel signs kept
    expect(normalizeName("...")).toBe("");
  });

  it("extKey cannot collide on ':'", () => {
    expect(extKey("a:b", "c")).not.toBe(extKey("a", "b:c"));
  });
});

describe("trigramSimilarity", () => {
  it("is 1 for equal names after normalizing and ranks near names above far ones", () => {
    expect(trigramSimilarity("Shri Narendra Modi", "narendra modi")).toBe(1);
    expect(trigramSimilarity("Narendra Modi", "Narendra D. Modi")).toBeGreaterThan(trigramSimilarity("Narendra Modi", "Rahul Gandhi"));
    expect(trigramSimilarity("", "x")).toBe(0);
  });
});

describe("matchPerson", () => {
  it("rule 1: an ExternalId wins, no new mapping", () => {
    const ext = new Map([[extKey("myneta", "42"), "p2"]]);
    expect(matchPerson({ system: "myneta", value: "42", name: "Someone Else" }, people, ext)).toEqual({ personId: "p2", saveExternalId: false });
  });

  it("rule 2: exact normalized name plus DOB, state code or constituency", () => {
    const base = { system: "myneta", value: "1", name: "Shri Narendra Modi" };
    expect(matchPerson({ ...base, dateOfBirth: "1950-09-17" }, people, none)).toEqual({ personId: "p1", saveExternalId: true });
    expect(matchPerson({ ...base, stateCode: "gj" }, people, none)).toEqual({ personId: "p1", saveExternalId: true });
    expect(matchPerson({ ...base, constituency: "VARANASI" }, people, none)).toEqual({ personId: "p1", saveExternalId: true });
    expect(matchPerson({ ...base, value: "3", name: "Amit Shah", stateCode: "MH" }, people, none)).toEqual({ personId: "p4", saveExternalId: true });
  });

  it("rule 3: a name alone, a disagreeing field or two hits go to review with the 3 closest names", () => {
    const nameOnly = matchPerson({ system: "myneta", value: "1", name: "Narendra Modi" }, people, none);
    expect(nameOnly).toMatchObject({ failed: "unmatched" });
    const wrongDob = matchPerson({ system: "myneta", value: "1", name: "Narendra Modi", dateOfBirth: "1951-01-01" }, people, none);
    expect(wrongDob).toMatchObject({ failed: "unmatched" });
    const twoHits = matchPerson({ system: "x", value: "1", name: "Amit Shah", stateCode: "GJ", constituency: "Gandhinagar" }, [...people, row("p6", "Amit Shah", { constituency: "Gandhinagar" })], none);
    expect(twoHits).toMatchObject({ failed: "unmatched" });
    // a conflicting field blocks rule 2 even when another field agrees
    const conflict = matchPerson({ system: "x", value: "1", name: "Narendra Modi", stateCode: "GJ", dateOfBirth: "1951-01-01" }, people, none);
    expect(conflict).toMatchObject({ failed: "unmatched" });
    // two names that normalize to "" never match each other
    expect(matchPerson({ system: "x", value: "1", name: "...", stateCode: "GJ" }, [row("z", "!!", { stateCode: "GJ" })], none)).toMatchObject({ failed: "unmatched" });
    // non-Latin names match exactly
    expect(matchPerson({ system: "x", value: "1", name: "नरेन्द्र मोदी", stateCode: "GJ" }, [row("h", "नरेन्द्र मोदी", { stateCode: "GJ" }), row("k", "राहुल गांधी", { stateCode: "GJ" })], none))
      .toEqual({ personId: "h", saveExternalId: true });
    if (!("failed" in nameOnly)) throw new Error("expected unmatched");
    expect(nameOnly.candidates).toHaveLength(3);
    expect(nameOnly.candidates[0]).toEqual({ personId: "p1", name: "Narendra Modi", score: 1 });
    expect(nameOnly.candidates[0].score).toBeGreaterThanOrEqual(nameOnly.candidates[1].score);
  });
});

it("a name match never takes a person who has another id in the same system", () => {
  const hint = { system: "s", value: "2", name: "Rahul Gandhi", stateCode: "KL" };
  expect(matchPerson(hint, people, new Map([[extKey("s", "1"), "p2"]]))).toMatchObject({ failed: "unmatched" });
  expect(matchPerson(hint, people, new Map([[extKey("sx", "1"), "p2"]]))).toEqual({ personId: "p2", saveExternalId: true });
});

describe("lookalikes (Story 8.11)", () => {
  const hint = (o = {}) => ({ system: "s", value: "1", name: "Nitin Jairam Gadkari", stateCode: "MH", constituency: "Nagpur", dateOfBirth: "1957-05-27", ...o });
  const ids = (h: ReturnType<typeof hint>, ps: PersonRow[], taken: string[] = []) => lookalikes(h, ps, new Set(taken)).map((p) => p.id);

  it("finds the same seat, and a similar name with the same birth date or State", () => {
    expect(ids(hint(), [
      row("seat", "N. J. Gadkari", { stateCode: "MH", constituency: "Nagpur" }), row("seat2", "Vilas Muttemwar", { stateCode: "MH", constituency: "Nagpur" }), row("seat3", "Nitish Kumar", { stateCode: "MH", constituency: "Nagpur" }), row("state", "Nitin Gadkari", { stateCode: "MH" }),
      row("dob", "Nitin Gadkari", { dateOfBirth: new Date("1957-05-27") }), row("no", "Sharad Pawar", { stateCode: "MH" }), row("far", "Nitin Gadkari", { stateCode: "BR" }),
    ])).toEqual(["seat", "state", "dob"]);
  });

  it("initials that agree: two in any State, one in the same State only", () => {
    const h = (name: string, stateCode = "GJ") => ({ system: "s", value: "1", name, stateCode });
    const ps = [row("two", "J.P. Nadda", { stateCode: "HP" }), row("one", "P. Chidambaram", { stateCode: "TN" })];
    const hits = (name: string, st?: string) => lookalikes(h(name, st), ps, new Set()).map((p) => p.id);
    expect([hits("Jagat Prakash Nadda"), hits("Jagat Kumar Nadda"), hits("Nadda"), hits("Palaniappan Chidambaram", "TN"), hits("Palaniappan Chidambaram")]).toEqual([["two"], [], [], ["one"], []]);
  });

  it("not someone with another birth date, or another id in the same system; an exact name always counts", () => {
    const other = { stateCode: "MH", constituency: "Nagpur" };
    expect(ids(hint(), [row("a", "Nitin Gadkari", { stateCode: "MH", dateOfBirth: new Date("1990-01-01") })])).toEqual([]);
    expect(ids(hint(), [row("a", "Nitin Gadkari", { ...other, dateOfBirth: new Date("1990-01-01") }), row("b", "Vilas Muttemwar", { ...other, dateOfBirth: new Date("1949-03-22") })])).toEqual(["a"]); // Sources disagree on birth dates
    expect(ids(hint(), [row("a", "Nitin Gadkari", other)], ["a"])).toEqual([]);
    expect(ids(hint(), [row("a", "Nitin Jairam Gadkari", { dateOfBirth: new Date("1990-01-01") })], ["a"])).toEqual(["a"]);
  });
});
