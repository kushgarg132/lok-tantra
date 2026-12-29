import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({
  suppression: { findMany: vi.fn() }, institution: { findMany: vi.fn() }, position: { findMany: vi.fn() }, timelineEvent: { findMany: vi.fn() },
  politicalParty: { findMany: vi.fn() }, mediaAsset: { findMany: vi.fn(async () => [] as unknown[]) },
}));
vi.mock("@/lib/db", () => ({ prisma }));

import { OFFICE_CARDS } from "@/data/office-cards";
import type { PowerView } from "@/types/views/power";
import { testApp } from "./helpers";

let app: FastifyInstance;
const get = (q = "") => app.inject({ method: "GET", url: `/api/views/power${q}` });
const view = async () => (await get()).json() as PowerView;
const office = async (id: string) => (await view()).offices.find((o) => o.id === id)!;

const d = (s: string) => new Date(s);
const inst = (slug: string, powerStatements: unknown = null) => ({ id: `i-${slug}`, slug, powerStatements });
const term = (id: string, name: string, start: string, end: string | null, over = {}) => ({
  id, startDate: d(start), endDate: end ? d(end) : null, startDateApproximate: false, partyName: null, sourceUrl: null,
  source: { url: "https://source.gov.in" }, person: { id: `p-${id}`, name, photoUrl: null }, ...over,
});
const pos = (title: string, institutionId: string, tenures: unknown[], over = {}) => ({ id: `pos-${title}`, title, institutionId, powerStatements: null, vacancies: [], tenures, ...over });
const POWER = { text: "Heads the government.", articles: ["74"], basis: "constitution", source: null };

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => {
  vi.resetAllMocks();
  prisma.mediaAsset.findMany.mockResolvedValue([]);
  prisma.suppression.findMany.mockResolvedValue([]);
  prisma.institution.findMany.mockResolvedValue(OFFICE_CARDS.map((c) => inst(c.id)));
  prisma.position.findMany.mockResolvedValue([]);
  prisma.timelineEvent.findMany.mockResolvedValue([]);
  prisma.politicalParty.findMany.mockResolvedValue([]);
});

describe("GET /api/views/power", () => {
  it("returns the twelve offices in board order, even with an empty database", async () => {
    prisma.institution.findMany.mockResolvedValue([]);
    const v = await view();
    expect(v.offices.map((o) => o.id)).toEqual(OFFICE_CARDS.map((c) => c.id));
    expect(v.offices.every((o) => o.terms.length === 0 && o.focusIds.includes(o.id))).toBe(true);
    expect(v.events).toEqual([]);
  });

  it("shows the Prime Minister on the Council of Ministers and the Vice President on the Rajya Sabha", async () => {
    prisma.position.findMany.mockResolvedValue([
      pos("Prime Minister of India", "i-pm", [term("t1", "First PM", "1947-08-15", "1964-05-27", { partyName: "INC" })]),
      pos("Vice President of India", "i-vice-president", [term("t2", "A VP", "1952-05-13", null)]),
    ]);
    const v = await view();
    const of = (id: string) => v.offices.find((o) => o.id === id)!.terms;
    expect(of("pm")).toEqual([{ id: "t1", name: "First PM", photo: null, party: "INC", startDate: "1947-08-15", startDateApproximate: false, endDate: "1964-05-27", sourceUrl: null }]);
    expect(of("vice-president")[0].sourceUrl).toBe("https://source.gov.in");
    expect(of("council-of-ministers")).toEqual(of("pm"));
    expect(of("rajya-sabha")).toEqual(of("vice-president"));
    expect(of("cag")).toEqual([]);
  });

  it("leaves out a hidden party: the person's, or the party itself", async () => {
    prisma.position.findMany.mockResolvedValue([pos("Prime Minister of India", "i-pm", [
      term("t1", "A", "1990-01-01", "1991-01-01", { partyName: "Janata Dal" }), term("t2", "B", "1991-01-01", "1992-01-01", { partyName: "Party B" }), term("t3", "C", "1992-01-01", null, { partyName: "Party C" }),
    ])]);
    prisma.suppression.findMany.mockResolvedValue([
      { entityType: "Person", entityId: "p-t1", field: "partyId" }, { entityType: "PoliticalParty", entityId: "party-b", field: "*" },
    ]);
    prisma.politicalParty.findMany.mockResolvedValue([{ name: "Party B", abbreviation: "PB" }]);
    expect((await office("pm")).terms.map((t) => t.party)).toEqual([null, null, "Party C"]);
  });

  it("a hidden event date drops that event, not the whole view", async () => {
    const e = (id: string) => ({ id, date: d("1985-01-15"), displayDate: "1985", title: id, description: "x" });
    prisma.timelineEvent.findMany.mockResolvedValue([e("e1"), e("e2")]);
    prisma.suppression.findMany.mockResolvedValue([{ entityType: "TimelineEvent", entityId: "e1", field: "date" }]);
    expect((await view()).events.map((x) => x.title)).toEqual(["e2"]);
  });

  it("carries the ids old ?focus= links used", async () => {
    prisma.position.findMany.mockResolvedValue([pos("Chief Election Commissioner of India", "i-eci", [])]);
    expect((await office("eci")).focusIds).toEqual(["eci", "i-eci", "pos-Chief Election Commissioner of India"]);
  });

  it("gives the powers of the Office, or of its Institution when the Office has none", async () => {
    prisma.institution.findMany.mockResolvedValue([inst("pm", [{ ...POWER, text: "Institution." }]), inst("cag", [POWER])]);
    prisma.position.findMany.mockResolvedValue([
      pos("Prime Minister of India", "i-pm", [], { powerStatements: [POWER] }), pos("Comptroller and Auditor General of India", "i-cag", []),
    ]);
    const v = await view();
    const of = (id: string) => v.offices.find((o) => o.id === id)!.powers;
    expect(of("pm")).toEqual([POWER]);
    expect(of("cag")).toEqual([POWER]);
    // The Council is another body than the Prime Minister: it does not borrow that Office's powers.
    expect(of("council-of-ministers")).toEqual([]);
  });

  it("gives a holder's stored photo, and no other site's address", async () => {
    const person = { id: "p-ok", name: "Shown", photoUrl: "https://commons.wikimedia.org/wiki/Special:FilePath/A.jpg?width=400" };
    prisma.position.findMany.mockResolvedValue([pos("President of India", "i-president", [term("ok", "Shown", "1970-01-01", null, { person })])]);
    prisma.mediaAsset.findMany.mockResolvedValueOnce([{ entityId: "p-ok", sourceUrl: "https://commons.wikimedia.org/wiki/File:A.jpg", variants: { avatar: "/s", card: "/l", licence: "CC0", author: "A" } }]);
    expect((await office("president")).terms[0].photo).toEqual({ small: "/s", large: "/l", licence: "CC0", author: "A", page: "https://commons.wikimedia.org/wiki/File:A.jpg" });
    expect((await office("president")).terms[0].photo).toBeNull();
    expect((await get()).body).not.toContain("wikimedia");
  });

  it("leaves out a hidden Person, Tenure, Position, Institution and event, and a hidden photo", async () => {
    const hide = (entityType: string, entityId: string, field = "*") => ({ entityType, entityId, field });
    prisma.suppression.findMany.mockResolvedValue([
      hide("Person", "p-hp"), hide("Tenure", "ht"), hide("Position", "pos-Cabinet Secretary of India"), hide("Institution", "i-cag"),
      hide("TimelineEvent", "he"), hide("Person", "p-ok", "photoUrl"),
    ]);
    prisma.position.findMany.mockResolvedValue([
      pos("President of India", "i-president", [
        term("hp", "HIDDEN person", "1950-01-26", "1960-01-01"), term("ht", "HIDDEN term", "1960-01-01", "1970-01-01"),
        term("ok", "Shown", "1970-01-01", null, { person: { id: "p-ok", name: "Shown", photoUrl: "HIDDEN.jpg" } })]),
      pos("Cabinet Secretary of India", "i-cabinet-secretary", [term("c", "HIDDEN by office", "1950-02-06", null)]),
      pos("Comptroller and Auditor General of India", "i-cag", [term("g", "HIDDEN by body", "1950-01-26", null)]),
    ]);
    prisma.timelineEvent.findMany.mockResolvedValue([
      { id: "he", date: d("1951-01-01"), displayDate: "1951", title: "HIDDEN event", description: "x" },
      { id: "e", date: d("1951-10-25"), displayDate: "1951-52", title: "First General Election", description: "y" },
    ]);
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain("HIDDEN");
    expect(res.json().offices[0].terms).toHaveLength(1);
    expect(res.json().events).toEqual([{ date: "1951-10-25", displayDate: "1951-52", title: "First General Election", description: "y" }]);
  });

  it("sets vacantSince only from an open Vacancy with nobody in office", async () => {
    const vacancies = [{ startsOn: d("2026-10-01") }];
    prisma.position.findMany.mockResolvedValue([
      pos("Speaker of the Lok Sabha", "i-lok-sabha", [term("a", "Old", "2019-06-19", "2026-10-01")], { vacancies }),
      pos("Chief Justice of India", "i-supreme-court", [term("b", "Now", "2025-11-24", null)], { vacancies }),
      pos("Cabinet Secretary of India", "i-cabinet-secretary", [term("c", "Past", "2010-01-01", "2012-01-01")]),
    ]);
    const v = await view();
    const of = (id: string) => v.offices.find((o) => o.id === id)!.vacantSince;
    expect([of("lok-sabha"), of("supreme-court"), of("cabinet-secretary")]).toEqual(["2026-10-01", null, null]);
  });

  it("answers 400 to an unknown query parameter", async () => expect((await get("?x=1")).statusCode).toBe(400));
});
