import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("../../fetch", async (orig) => ({ ...(await orig<typeof import("../../fetch")>()), httpGet: http.get }));

import { applyProposals } from "../../apply/apply";
import { undo } from "../../apply/undo";
import { checkAdapter } from "../../contract";
import { RobotsDisallowedError } from "../../fetch";
import { validate } from "../../rules";
import { runAdapter } from "../../run";
import type { RawDoc } from "../../types";
import { actPageOf, indiaCode, isoDate, itemUrl, LISTING_URL, listingOf, normTitle } from "../india-code";

// Fixtures are hand-written: India Code's robots.txt answered HTTP 500 on 2026-12-18 (see the story's Probe).
type Row = Record<string, unknown>;
const NOW = new Date("2026-12-18T00:00:00Z");
const html = (f: string) => readFileSync(join(__dirname, "../__fixtures__/india-code", f), "utf8");
const DPDP = "123456789/19868", JAN = "123456789/19842", REPEAL = "123456789/20001";
const seed = (o: Record<string, Row[]> = {}) => { fake.current = fakePrisma(o as never); };
const rows = (n: string) => fake.current.rows(n);
const serve = () => http.get.mockImplementation(async (url: string) => {
  const body = url === LISTING_URL ? html("listing.html") : html(`act-${/\/(\d+)\?/.exec(url)![1]}.html`);
  return { key: url, url, body, contentType: "text/html", status: 200 };
});
let docs: RawDoc[] = [];
const doc = (handle: string) => docs.find((d) => d.key === `act:${handle}`)!;

beforeEach(async () => {
  seed(); http.get.mockReset(); serve();
  docs = await indiaCode.fetch();
});

describe("india-code pages", () => {
  it("reads the listing and the item pages", () => {
    expect(listingOf(html("listing.html"))).toEqual([
      { handle: DPDP, title: "The Digital Personal Data Protection Act, 2023", number: "22", enactedOn: "2023-08-11" },
      { handle: JAN, title: "The Jan Vishwas (Amendment of Provisions) Act, 2023", number: "20", enactedOn: "2023-08-09" },
      { handle: REPEAL, title: "The Example Repealing Act, 2023", number: "1", enactedOn: "2024-01-02" },
    ]);
    expect(actPageOf(html("act-19868.html"))).toEqual({ year: 2023, longTitle: expect.stringMatching(/^An Act to provide for the processing of digital personal data/) });
    expect(() => listingOf("<table><tr><th>Name</th></tr></table>")).toThrow(/no listing table/);
  });

  it("dates and titles", () => {
    expect([isoDate("11-Aug-2023"), isoDate("02-01-2024"), isoDate("2024-01-02"), isoDate("Aug 2023"), isoDate("11-Foo-2023")]).toEqual(["2023-08-11", "2024-01-02", "2024-01-02", null, null]);
    expect(normTitle("The Digital Personal Data Protection Bill, 2023")).toBe(normTitle("The Digital Personal Data Protection Act, 2023"));
    expect(normTitle("The Waqf (Amendment) Bill, 2024")).toBe("waqf amendment act");
  });

  it("fetch reduces each item page to the fields parse reads", () => {
    expect(docs.map((d) => d.key)).toEqual(["listing", `act:${DPDP}`, `act:${JAN}`, `act:${REPEAL}`]);
    expect(doc(DPDP).url).toBe(itemUrl(DPDP));
    expect(Object.keys(JSON.parse(doc(DPDP).body)).sort()).toEqual(["enactedOn", "handle", "longTitle", "number", "title", "year"]);
    expect(doc(DPDP).body).not.toMatch(/Ministry|<td/);
    expect(indiaCode.countItems!(docs[0])).toBe(3);
  });

  it("skips one failing item page; a robots refusal stops the run", async () => {
    http.get.mockReset(); serve();
    http.get.mockImplementationOnce(async () => ({ key: LISTING_URL, url: LISTING_URL, body: html("listing.html"), contentType: "text/html", status: 200 }))
      .mockRejectedValueOnce(Object.assign(new Error("HTTP 404"), { httpStatus: 404 }));
    expect((await indiaCode.fetch()).map((d) => d.key)).toEqual(["listing", `act:${JAN}`, `act:${REPEAL}`]);
    http.get.mockReset();
    http.get.mockRejectedValue(new RobotsDisallowedError(LISTING_URL));
    await expect(indiaCode.fetch()).rejects.toBeInstanceOf(RobotsDisallowedError);
  });

  it("passes the adapter contract", () => expect(() => checkAdapter(indiaCode)).not.toThrow());
});

describe("india-code parse and rules", () => {
  it("a new act: a create with an AI summary request and no bill", async () => {
    expect(await indiaCode.parse(docs[0])).toEqual([]);
    const [p] = await indiaCode.parse(doc(DPDP));
    expect(p).toMatchObject({
      entityType: "act", op: "create", matchKey: `india-code:${DPDP}`, sourceUrl: itemUrl(DPDP),
      after: { title: "The Digital Personal Data Protection Act, 2023", year: 2023, enactedOn: "2023-08-11", billId: null },
    });
    expect(p.after).not.toHaveProperty("summary");
    expect(p.ai).toEqual([{ kind: "act", field: "summary", text: expect.stringContaining("An Act to provide for the processing") }]);
    expect(validate(p, { now: NOW })).toEqual([]);
    expect(indiaCode.schema.safeParse(p).success).toBe(true);
  });

  it("links the one unlinked Bill with the same normalized title, not a later or linked one", async () => {
    seed({ bill: [
      { id: "b-dpdp", title: "The Digital Personal Data Protection Bill, 2023", actId: null },
      { id: "b-later", title: "The Jan Vishwas (Amendment of Provisions) Bill, 2025", actId: null },
      { id: "b-linked", title: "The Jan Vishwas (Amendment of Provisions) Bill, 2022", actId: "a-old" },
    ] });
    expect((await indiaCode.parse(doc(DPDP)))[0].after.billId).toBe("b-dpdp");
    expect((await indiaCode.parse(doc(JAN)))[0].after.billId).toBeNull();
    seed({ bill: [{ id: "b1", title: "The Digital Personal Data Protection Bill, 2022", actId: null }, { id: "b2", title: "The Digital Personal Data Protection Bill, 2023", actId: null }] });
    expect((await indiaCode.parse(doc(DPDP)))[0].after.billId).toBeNull(); // two candidates: no guess
  });

  it("rejects a year that is not the year of enactedOn", async () => {
    const [p] = await indiaCode.parse(doc(REPEAL));
    expect(p.after).toMatchObject({ year: 2023, enactedOn: "2024-01-02" });
    expect(validate(p, { now: NOW })).toEqual(["year_mismatch"]);
    expect(validate({ ...p, after: { ...p.after, title: " ", enactedOn: null } }, { now: NOW })).toEqual(["no_title", "no_enacted"]);
  });

  it("an Act already mapped, or stored with the same title and year, is not proposed", async () => {
    seed({ externalId: [{ id: "x1", entityType: "act", entityId: "a1", system: "india-code", value: DPDP }] });
    expect(await indiaCode.parse(doc(DPDP))).toEqual([]);
    seed({ act: [{ id: "a2", title: "The Digital Personal Data Protection Act, 2023", year: 2023 }] });
    expect(await indiaCode.parse(doc(DPDP))).toEqual([]);
  });
});

describe("india-code run, review and apply", () => {
  it("goes to review with the summary pending (AI off); approve creates and links; undo removes both", async () => {
    seed({ bill: [{ id: "b-dpdp", title: "The Digital Personal Data Protection Bill, 2023", actId: null }] });
    const res = await runAdapter(indiaCode, { now: NOW, docs: [docs[0], doc(DPDP)] });
    expect(res.counts).toMatchObject({ proposals: 1, applied: 0, review: 1 });
    const [cp] = rows("changeProposal");
    expect(cp).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["ai_review"], aiPending: true, aiKeys: ["summary"] });
    expect((cp.after as Row).summary).toBeNull();

    expect((await applyProposals([cp.id as string], { status: "APPROVED", reviewedBy: "kush" })).applied).toEqual([cp.id]);
    const [act] = rows("act");
    expect(act).toMatchObject({ title: "The Digital Personal Data Protection Act, 2023", year: 2023, enactedOn: new Date("2023-08-11T00:00:00Z"), summary: null });
    expect(rows("bill")[0].actId).toBe(act.id);
    expect(rows("externalId")).toEqual([expect.objectContaining({ entityType: "act", entityId: act.id, system: "india-code", value: DPDP })]);
    expect(rows("dataProvenance")).toEqual([expect.objectContaining({ entityType: "act", entityId: act.id, rawData: expect.objectContaining({ sourceUrl: itemUrl(DPDP) }) })]);

    // Next week the Act is mapped: nothing proposed.
    expect(await indiaCode.parse(doc(DPDP))).toEqual([]);

    await undo(cp.id as string, "kush");
    expect(rows("act")).toEqual([]);
    expect(rows("bill")[0].actId).toBeNull();
    expect(rows("externalId")).toEqual([]);
  });

  it("a reviewer's summary is stored; a Bill linked meanwhile fails the apply", async () => {
    seed({ bill: [{ id: "b-dpdp", title: "The Digital Personal Data Protection Bill, 2023", actId: null }] });
    await runAdapter(indiaCode, { now: NOW, docs: [doc(DPDP)] });
    const [cp] = rows("changeProposal");
    (cp.after as Row).summary = "Sets rules for handling personal data in digital form.";
    expect((await applyProposals([cp.id as string], { status: "APPROVED" })).applied).toHaveLength(1);
    expect(rows("act")[0].summary).toBe("Sets rules for handling personal data in digital form.");

    seed({ bill: [{ id: "b-dpdp", title: "The Digital Personal Data Protection Bill, 2023", actId: null }] });
    await runAdapter(indiaCode, { now: NOW, docs: [doc(DPDP)] });
    rows("bill")[0].actId = "a-other";
    expect((await applyProposals([rows("changeProposal")[0].id as string], { status: "APPROVED" })).failed).toHaveLength(1);
    expect(rows("act")).toEqual([]);
  });
});
