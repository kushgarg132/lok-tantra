import { describe, expect, it } from "vitest";
import { OFFICE_CARDS, type OfficeId } from "@/data/office-cards";
import type { PowerOffice, PowerTerm, PowerView } from "@/types/views/power";
import { findOffices, holderAt, linksOf, rulesApply, parseParams, powerHref, stopIndexAt, stops } from "../power-model";

const today = "2026-12-29";
const term = (name: string, startDate: string, endDate: string | null = null): PowerTerm =>
  ({ id: `${name}-${startDate}`, name, photoUrl: null, party: null, startDate, startDateApproximate: false, endDate, sourceUrl: null });
const office = (id: OfficeId, terms: PowerTerm[] = [], over: Partial<PowerOffice> = {}): PowerOffice =>
  ({ id, focusIds: [id], vacantSince: null, powers: [], terms, ...over });

const presidents = office("president", [term("Ram Nath Kovind", "2017-07-25", "2022-07-25"), term("Droupadi Murmu", "2022-07-25")]);
const pms = office("pm", [term("Atal Bihari Vajpayee", "1996-05-16", "1996-06-01"), term("Narendra Modi", "2014-05-26")], { focusIds: ["pm", "inst-9", "pos-9"] });
const cagFrom2024 = office("cag", [term("K Sanjay Murthy", "2024-11-21")]);
const speakers = office("lok-sabha", [term("M. A. Ayyangar", "1956-03-08", "1957-05-10"), term("Om Birla", "2019-06-19")]);
const empty = office("upsc");
const held: Partial<Record<OfficeId, PowerOffice>> = { president: presidents, pm: pms, "council-of-ministers": office("council-of-ministers", pms.terms), cag: cagFrom2024, "lok-sabha": speakers };
const view: PowerView = {
  offices: OFFICE_CARDS.map((c) => held[c.id] ?? office(c.id)),
  events: [
    { date: "1947-08-15", displayDate: "15 August 1947", title: "Independence", description: "India becomes independent." },
    { date: "2014-05-26", displayDate: "2014", title: "New government", description: "Sworn in." },
  ],
};

describe("holderAt", () => {
  it("CAG in 1990: exists, but we hold no term", () => expect(holderAt("cag", cagFrom2024, "1990-01-01", today)).toEqual({ kind: "no-record" }));
  it("Speaker in 1958, a gap in our data, is not called vacant", () => expect(holderAt("lok-sabha", speakers, "1958-01-01", today).kind).toBe("no-record"));
  it("before the office began", () => expect(holderAt("upsc", empty, "1948-01-01", today)).toEqual({ kind: "not-yet", from: "1950-01-26" }));
  it("vacant only today, from an open Vacancy", () => {
    const o = office("lok-sabha", [term("Old", "2019-06-19", "2026-10-01")], { vacantSince: "2026-10-02" });
    expect(holderAt("lok-sabha", o, today, today)).toEqual({ kind: "vacant", since: "2026-10-02" });
    expect(holderAt("lok-sabha", o, "2026-11-01", today)).toEqual({ kind: "no-record" });
  });
  it("a handover day shows the newer holder", () =>
    expect(holderAt("president", presidents, "2022-07-25", today)).toMatchObject({ kind: "held", term: { name: "Droupadi Murmu" } }));
  it("no data at all still answers", () => expect(holderAt("pm", undefined, today, today)).toEqual({ kind: "no-record" }));
});

describe("linksOf", () => {
  const to = (id: OfficeId, other: OfficeId, date = today) => linksOf(id, date).find((l) => l.other === other);
  it("Election Commission: appointed by the President, no committee note in 2015", () => {
    const then = to("eci", "president", "2015-01-01")!;
    expect(then).toMatchObject({ direction: "in", labels: ["Appointed by"] });
    expect(then.links.map((l) => l.note)).toEqual([undefined]);
    expect(to("eci", "president")!.links[0].note).toMatch(/committee/);
  });
  it("one entry per linked office, both labels kept, coloured by the first link in the file", () => {
    const vp = linksOf("vice-president", today);
    expect(vp.map((l) => l.other).sort()).toEqual(["lok-sabha", "rajya-sabha"]);
    expect(to("vice-president", "rajya-sabha")).toMatchObject({ direction: "out", labels: ["Chairs", "Elected by"] });
    expect(to("rajya-sabha", "vice-president")).toMatchObject({ direction: "in", labels: ["Chaired by", "Helps elect"] });
    expect(to("pm", "council-of-ministers")).toMatchObject({ direction: "out", labels: ["Chairs"] });
  });
  it("holding to account and getting reports act on the other office", () => {
    expect(to("lok-sabha", "council-of-ministers")).toMatchObject({ direction: "out", labels: ["Holds to account"] });
    expect(to("council-of-ministers", "lok-sabha")).toMatchObject({ direction: "in", labels: ["Answers to"] });
    expect(to("pm", "cabinet-secretary")).toMatchObject({ direction: "out", labels: ["Gets reports from"] });
    expect(to("cabinet-secretary", "pm")).toMatchObject({ direction: "in", labels: ["Reports to"] });
  });
  it("no link before the Constitution, or before both offices exist", () => {
    for (const c of OFFICE_CARDS) expect(linksOf(c.id, "1948-01-01"), c.id).toEqual([]);
    expect(linksOf("rajya-sabha", "1951-01-01")).toEqual([]);
    expect(linksOf("president", "1951-01-01").map((l) => l.other)).not.toContain("rajya-sabha");
    expect(to("lok-sabha", "council-of-ministers", "1951-01-01")).toBeUndefined(); // a provisional Parliament sat then
    expect(to("president", "pm", "1950-01-26")).toMatchObject({ labels: ["Appoints"] });
    expect(linksOf("rajya-sabha", "1952-04-17")).not.toEqual([]);
  });
  it("removal and term rules hold only from the Constitution and the office's own start", () => {
    expect([rulesApply("pm", "1948-01-01"), rulesApply("pm", "1950-01-26"), rulesApply("rajya-sabha", "1951-01-01"), rulesApply("eci", today)]).toEqual([false, true, false, true]);
  });
});

describe("stops", () => {
  const s = stops(view, today);
  it("one per date, event title wins over a change of holder, ends today", () => {
    expect(s.map((x) => x.date)).toEqual(Array.from(new Set(s.map((x) => x.date))).sort());
    expect(s.find((x) => x.date === "2014-05-26")).toEqual({ date: "2014-05-26", label: "New government", detail: "Sworn in.", about: "2014" });
    expect(s.at(-1)).toEqual({ date: today, label: "Today", detail: null });
  });
  it("an event we know only by its year carries that year; an exact one carries nothing extra", () => {
    expect(s.find((x) => x.date === "1947-08-15")).toEqual({ date: "1947-08-15", label: "Independence", detail: "India becomes independent." });
  });
  it("a stop from a change of holder names the person and office", () => {
    expect(s.find((x) => x.date === "2022-07-25")?.label).toBe("Droupadi Murmu becomes President");
    expect(s.find((x) => x.date === "2019-06-19")?.label).toBe("Om Birla becomes Speaker of the Lok Sabha");
    expect(s.find((x) => x.date === "1996-05-16")?.label).toBe("Atal Bihari Vajpayee becomes Prime Minister"); // once, not also for the Council
  });
  it("leaves out a second term in a row, an approximate start and a future date", () => {
    const v: PowerView = { offices: [office("president", [term("A", "1952-05-13", "1957-05-13"), term("A", "1957-05-13"), term("B", "2030-01-01"), { ...term("C", "1960-01-01"), startDateApproximate: true }])], events: [] };
    expect(stops(v, today).map((x) => x.date)).toEqual(["1952-05-13", today]);
  });
  it("a term recorded from before the office began starts with the office", () => // our record has the President from the day of the election
    expect(stops({ offices: [office("president", [term("Rajendra Prasad", "1950-01-24")])], events: [] }, today)[0]).toEqual({ date: "1950-01-26", label: "Rajendra Prasad becomes President", detail: null }));
  it("a change made today keeps the word Today", () =>
    expect(stops({ offices: [office("president", [term("A", today)])], events: [] }, today)).toEqual([{ date: today, label: "Today", detail: "A becomes President" }]));
  it("finds the last stop on or before a date", () => {
    expect(s[stopIndexAt(s, "2016-01-01")].date).toBe("2014-05-26");
    expect(stopIndexAt(s, "1900-01-01")).toBe(0);
    expect(stopIndexAt(s, today)).toBe(s.length - 1);
  });
});

describe("params", () => {
  it("unknown office and impossible date", () =>
    expect(parseParams({ office: "nonsense", on: "2031-02-30" }, view, today)).toEqual({ office: null, on: null, notice: "unknown-office" }));
  it("a future date, or one before the first stop, falls back to today with a notice", () => {
    for (const on of ["2030-01-01", "1900-01-01", "soon"]) expect(parseParams({ office: "eci", on }, view, today)).toEqual({ office: "eci", on: null, notice: "bad-date" });
  });
  it("an old focus id selects its office; office wins over focus", () => {
    expect(parseParams({ focus: "pos-9" }, view, today).office).toBe("pm");
    expect(parseParams({ office: "eci", focus: "pos-9" }, view, today).office).toBe("eci");
  });
  it("a repeated or empty parameter does not throw", () => {
    expect(parseParams({ office: ["eci", "pm"], on: "" } as never, view, today)).toEqual({ office: "eci", on: null, notice: null });
    expect(parseParams({}, view, today)).toEqual({ office: null, on: null, notice: null });
  });
  it("today is not a past date; a past date stays, also with no data", () => {
    expect(parseParams({ on: today }, view, today)).toEqual({ office: null, on: null, notice: null });
    expect(parseParams({ on: "2015-01-01" }, { offices: [], events: [] }, today).on).toBe("2015-01-01");
  });
  it("builds the address", () => {
    expect(powerHref({ office: null, on: null })).toBe("/power");
    expect(powerHref({ office: "eci", on: "2015-01-01" })).toBe("/power?office=eci&on=2015-01-01");
  });
});

describe("findOffices", () => {
  const ids = (q: string, date = today) => findOffices(q, view, date);
  it("finds 'murmu', 'election' and 'cag', ignores case, and returns [] for 'zzz' and ''", () => {
    expect(ids("MURMU")).toEqual([{ id: "president", match: "holder" }]);
    expect(ids("murmu", "2020-01-01")).toEqual([]);
    expect(ids("election")).toEqual([{ id: "eci", match: "office" }]);
    expect(ids(" cag ")).toEqual([{ id: "cag", match: "office" }]);
    expect(ids("cji")[0]).toEqual({ id: "supreme-court", match: "office" });
    expect([ids("zzz"), ids(""), ids("  ")]).toEqual([[], [], []]);
  });
});
