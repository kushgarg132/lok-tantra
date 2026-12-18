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
import { actPageOf, indiaCode, isoDate, itemUrl, LISTING_URL, listingOf, listingUrl, MAX_PAGES, normTitle } from "../india-code";

// Fixtures are hand-written: India Code's robots.txt answered HTTP 500 on 2026-12-18 (see the story's Probe).
type Row = Record<string, unknown>;
const NOW = new Date("2026-12-18T00:00:00Z");
const html = (f: string) => readFileSync(join(__dirname, "../__fixtures__/india-code", f), "utf8");
const DPDP = "123456789/19868", JAN = "123456789/19842", REPEAL = "123456789/20001";
const seed = (o: Record<string, Row[]> = {}) => { fake.current = fakePrisma(o as never); };
const rows = (n: string) => fake.current.rows(n);
const ok = (url: string, body: string) => ({ key: url, url, body, contentType: "text/html", status: 200 });
const serve = () => http.get.mockImplementation(async (url: string) => ok(url, url === LISTING_URL ? html("listing.html") : html(`act-${/\/(\d+)\?/.exec(url)![1]}.html`)));
/** A full listing page of 20 rows, handles 123456789/<start>..<start+19>. */
const fullPage = (start: number) => `<table><tr><th>Enactment Date</th><th>Act Number</th><th>Short Title</th><th>View</th></tr>${Array.from({ length: 20 }, (_, i) =>
  `<tr><td>01-Jan-2023</td><td>${i}</td><td>The Act ${start + i}, 2023</td><td><a href="/handle/123456789/${start + i}?x=1">View</a></td></tr>`).join("")}</table>`;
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
    expect([isoDate("11-Aug-2023"), isoDate("02-01-2024"), isoDate("2024-01-02"), isoDate("Aug 2023"), isoDate("11-Foo-2023"), isoDate("31-Feb-2023"), isoDate("2023-02-30")])
      .toEqual(["2023-08-11", "2024-01-02", "2024-01-02", null, null, null, null]);
    expect(normTitle("The Digital Personal Data Protection Bill, 2023")).toBe(normTitle("The Digital Personal Data Protection Act, 2023"));
    expect(normTitle("The Waqf (Amendment) Bill, 2024")).toBe("waqf amendment act");
  });

  it("fetch reduces each item page to the fields parse reads", () => {
    expect(docs.map((d) => d.key)).toEqual(["listing:0", `act:${DPDP}`, `act:${JAN}`, `act:${REPEAL}`]);
    expect(doc(DPDP).url).toBe(itemUrl(DPDP));
    expect(Object.keys(JSON.parse(doc(DPDP).body)).sort()).toEqual(["enactedOn", "handle", "longTitle", "number", "title", "year"]);
    expect(doc(DPDP).body).not.toMatch(/Ministry|<td/);
    expect(indiaCode.countItems!(docs[0])).toBe(3);
  });

  it("year: the item page's, else the title's, else the enactment date's", async () => {
    http.get.mockReset();
    http.get.mockImplementation(async (url: string) => ok(url, url === LISTING_URL
      ? html("listing.html").replace("The Digital Personal Data Protection Act, 2023", "The Digital Personal Data Protection Act") : "<p>no metadata</p>"));
    const d = (await indiaCode.fetch()).find((x) => x.key === `act:${DPDP}`)!;
    expect(JSON.parse(d.body)).toMatchObject({ year: 2023, longTitle: "" }); // from 11-Aug-2023
  });

  it("skips one failing item page; most failing fails the run; a robots refusal stops it", async () => {
    const refuse = (n: number) => { http.get.mockReset(); serve(); http.get.mockImplementationOnce(async () => ok(LISTING_URL, html("listing.html"))); for (let i = 0; i < n; i++) http.get.mockRejectedValueOnce(Object.assign(new Error("HTTP 404"), { httpStatus: 404 })); };
    refuse(1);
    expect((await indiaCode.fetch()).map((d) => d.key)).toEqual(["listing:0", `act:${JAN}`, `act:${REPEAL}`]);
    refuse(2);
    await expect(indiaCode.fetch()).rejects.toThrow("india-code: 2 of 3 act pages failed");
    http.get.mockReset();
    http.get.mockRejectedValue(new RobotsDisallowedError(LISTING_URL));
    await expect(indiaCode.fetch()).rejects.toBeInstanceOf(RobotsDisallowedError);
  });

  it("pages back until a known Act, at most MAX_PAGES pages", async () => {
    http.get.mockReset();
    http.get.mockImplementation(async (url: string) => {
      const page = Number(/offset=(\d+)/.exec(url)?.[1] ?? 0) / 20;
      return ok(url, url.includes("browse") ? fullPage(1000 + page * 20) : html("act-19868.html"));
    });
    const pages = (d: RawDoc[]) => d.filter((x) => x.key.startsWith("listing:")).map((x) => x.url);
    expect(pages(await indiaCode.fetch())).toEqual(Array.from({ length: MAX_PAGES }, (_, i) => listingUrl(i)));
    // An Act of page 2 already stored: page 2 is the last read, its known row not fetched again.
    seed({ externalId: [{ id: "x", entityType: "act", entityId: "a1", system: "india-code", value: "123456789/1045" }], act: [{ id: "a1", title: "The Act 1045, 2023", year: 2023, summary: "s" }] });
    const d = await indiaCode.fetch();
    expect(pages(d)).toEqual([listingUrl(0), listingUrl(1), listingUrl(2)]);
    expect(d.some((x) => x.key === "act:123456789/1045")).toBe(false);
    expect(d.filter((x) => x.key.startsWith("act:"))).toHaveLength(59);
  });

  it("is manual only: no schedule until the parser is checked against live pages", () => {
    expect(indiaCode.manualOnly).toBe(true);
    expect(() => checkAdapter(indiaCode)).not.toThrow();
  });
});

describe("india-code parse and rules", () => {
  it("a new act: a create with an AI summary request and no bill", async () => {
    expect(await indiaCode.parse(docs[0])).toEqual([]);
    const [p] = await indiaCode.parse(doc(DPDP));
    expect(p).toMatchObject({
      entityType: "act", op: "create", matchKey: `india-code:${DPDP}`, sourceUrl: itemUrl(DPDP),
      after: { title: "The Digital Personal Data Protection Act, 2023", year: 2023, enactedOn: "2023-08-11", billId: null, billTitle: null },
    });
    expect(p.after).not.toHaveProperty("summary");
    expect(p.ai).toEqual([{ kind: "act", field: "summary", text: expect.stringContaining("An Act to provide for the processing") }]);
    expect(validate(p, { now: NOW })).toEqual([]);
    expect(indiaCode.schema.safeParse(p).success).toBe(true);
  });

  it("links the one unlinked live Bill of that title from the Act's year or the year before", async () => {
    const T = "The Digital Personal Data Protection Bill";
    const link = async (bills: Row[]) => { seed({ bill: bills.map((b, i) => ({ id: `b${i}`, actId: null, status: "pending", ...b })) }); return (await indiaCode.parse(doc(DPDP)))[0].after; };
    expect(await link([{ title: `${T}, 2023` }])).toMatchObject({ billId: "b0", billTitle: `${T}, 2023` });
    expect(await link([{ title: `${T}, 2022` }])).toMatchObject({ billId: "b0" }); // introduced the year before
    expect(await link([{ title: `${T}, 2021` }])).toMatchObject({ billId: null }); // too old
    expect(await link([{ title: `${T}, 2025` }])).toMatchObject({ billId: null }); // after the Act
    expect(await link([{ title: T }])).toMatchObject({ billId: null }); // no year: ambiguous
    expect(await link([{ title: `${T}, 2023`, status: "lapsed" }])).toMatchObject({ billId: null });
    expect(await link([{ title: `${T}, 2023`, actId: "a-old" }])).toMatchObject({ billId: null });
    expect(await link([{ title: `${T}, 2022` }, { title: `${T}, 2023` }])).toMatchObject({ billId: null, billTitle: null }); // two: no guess
  });

  it("rejects a year that is not the year of enactedOn; a missing year or Long Title has its own check", async () => {
    const [p] = await indiaCode.parse(doc(REPEAL));
    expect(p.after).toMatchObject({ year: 2023, enactedOn: "2024-01-02" });
    expect(validate(p, { now: NOW })).toEqual(["year_mismatch"]);
    expect(validate({ ...p, after: { ...p.after, title: " ", enactedOn: null, year: null } }, { now: NOW })).toEqual(["no_title", "no_enacted", "no_year"]);
    expect(validate({ ...p, after: { ...p.after, year: "2024" } }, { now: NOW })).toEqual([]);
    const noLong = { ...doc(DPDP), body: JSON.stringify({ ...JSON.parse(doc(DPDP).body), longTitle: "" }) };
    const [q] = await indiaCode.parse(noLong);
    expect(q.ai).toBeUndefined();
    expect(validate(q, { now: NOW })).toEqual(["no_long_title"]);
  });

  it("an Act already mapped, or stored with the same title and year, is not proposed; an unknown year goes to review", async () => {
    seed({ externalId: [{ id: "x1", entityType: "act", entityId: "a1", system: "india-code", value: DPDP }], act: [{ id: "a1", title: "x", year: 2023, summary: "s" }] });
    expect(await indiaCode.parse(doc(DPDP))).toEqual([]);
    seed({ act: [{ id: "a2", title: "The Digital Personal Data Protection Act, 2023", year: 2023 }] });
    expect(await indiaCode.parse(doc(DPDP))).toEqual([]);
    const noYear = { ...doc(DPDP), body: JSON.stringify({ ...JSON.parse(doc(DPDP).body), year: null, enactedOn: null }) };
    const [p] = await indiaCode.parse(noYear);
    expect(validate(p, { now: NOW })).toEqual(["no_enacted", "no_year"]);
  });
});

describe("india-code run, review and apply", () => {
  const BILL = { id: "b-dpdp", title: "The Digital Personal Data Protection Bill, 2023", actId: null, status: "passed" };
  const approve = async (id: unknown) => applyProposals([id as string], { status: "APPROVED", reviewedBy: "kush" });

  it("goes to review with the summary pending (AI off); approve creates and links; undo removes both", async () => {
    seed({ bill: [BILL, { id: "b-other", title: "Other Bill, 2023", actId: null, status: "passed" }] });
    const res = await runAdapter(indiaCode, { now: NOW, docs: [docs[0], doc(DPDP)] });
    expect(res.counts).toMatchObject({ proposals: 1, applied: 0, review: 1 });
    const [cp] = rows("changeProposal");
    expect(cp).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["ai_review"], aiPending: true, aiKeys: ["summary"] });
    expect((cp.after as Row).summary).toBeNull();

    expect((await approve(cp.id)).applied).toEqual([cp.id]);
    const [act] = rows("act");
    expect(act).toMatchObject({ title: "The Digital Personal Data Protection Act, 2023", year: 2023, enactedOn: new Date("2023-08-11T00:00:00Z"), summary: null });
    expect(rows("bill")[0].actId).toBe(act.id);
    expect(rows("externalId")).toEqual([expect.objectContaining({ entityType: "act", entityId: act.id, system: "india-code", value: DPDP })]);
    expect(rows("dataProvenance")).toEqual([expect.objectContaining({ entityType: "act", entityId: act.id, rawData: expect.objectContaining({ sourceUrl: itemUrl(DPDP) }) })]);

    expect(await indiaCode.parse(doc(DPDP))).toEqual([]); // mapped: no create again

    rows("bill")[1].actId = act.id; // shortcut of the fake: no unique actId; only the Bill this proposal linked is unlinked
    await undo(cp.id as string, "kush");
    expect(rows("act")).toEqual([]);
    expect(rows("bill").map((b) => b.actId)).toEqual([null, act.id]);
    expect(rows("externalId")).toEqual([]);
  });

  it("an applied Act without a summary gets a reviewed summary-only update", async () => {
    seed();
    await runAdapter(indiaCode, { now: NOW, docs: [doc(DPDP)] });
    await approve(rows("changeProposal")[0].id); // approved without the AI field
    const actId = rows("act")[0].id;
    const next = await indiaCode.fetch(); // the mapped Act has no summary: its page is read again, asking for one
    const refresh = next.find((d) => d.key === `act:${DPDP}`)!;
    expect(JSON.parse(refresh.body)).toMatchObject({ refresh: true });
    expect(next.map((d) => d.key)).toEqual(["listing:0", `act:${DPDP}`, `act:${JAN}`, `act:${REPEAL}`]);

    await runAdapter(indiaCode, { now: NOW, docs: [refresh] });
    const up = rows("changeProposal").find((r) => r.op === "update")!;
    expect(up).toMatchObject({ entityId: actId, status: "NEEDS_REVIEW", failedChecks: ["ai_review"], aiPending: true, after: { label: "The Digital Personal Data Protection Act, 2023", summary: null } });
    expect((await approve(up.id)).failed).toEqual([up.id]); // no summary yet: nothing to write

    await runAdapter(indiaCode, { now: NOW, docs: [{ ...refresh, body: refresh.body + " " }] });
    const up2 = rows("changeProposal").find((r) => r.op === "update" && r.status === "NEEDS_REVIEW")!;
    (up2.after as Row).summary = "Sets rules for handling personal data in digital form.";
    expect((await approve(up2.id)).applied).toEqual([up2.id]);
    expect(rows("act")[0].summary).toBe("Sets rules for handling personal data in digital form.");
    await undo(up2.id as string, "kush");
    expect(rows("act")[0].summary).toBeNull();
    // A summary that is there already is never replaced.
    rows("act")[0].summary = "kept";
    expect(await indiaCode.parse({ ...refresh, body: refresh.body + "  " })).toEqual([]);
  });

  it("a whitespace-only summary is stored as null, in the proposal too, so undo holds", async () => {
    seed();
    await runAdapter(indiaCode, { now: NOW, docs: [doc(DPDP)] });
    const [cp] = rows("changeProposal");
    (cp.after as Row).summary = "   ";
    expect((await approve(cp.id)).applied).toHaveLength(1);
    expect(rows("act")[0].summary).toBeNull();
    expect((rows("changeProposal")[0].after as Row).summary).toBeNull();
    await undo(cp.id as string, "kush");
    expect(rows("act")).toEqual([]);
  });

  it("refuses at apply: a Bill linked meanwhile, an Act stored meanwhile, a duplicate India Code id, an impossible date", async () => {
    seed({ bill: [BILL] });
    await runAdapter(indiaCode, { now: NOW, docs: [doc(DPDP)] });
    const [cp] = rows("changeProposal");
    rows("bill")[0].actId = "a-other";
    expect((await approve(cp.id)).failed).toEqual([cp.id]);
    expect(rows("act")).toEqual([]);

    const fresh = async (setup: () => void) => {
      seed(); await runAdapter(indiaCode, { now: NOW, docs: [doc(DPDP)] }); setup();
      return (await approve(rows("changeProposal")[0].id)).failed.length;
    };
    expect(await fresh(() => rows("act").push({ id: "a9", title: "The Digital Personal Data Protection Act, 2023", year: 2023 } as never))).toBe(1);
    expect(await fresh(() => rows("externalId").push({ id: "x9", entityType: "act", entityId: "a9", system: "india-code", value: DPDP } as never))).toBe(1);
    expect(await fresh(() => { (rows("changeProposal")[0].after as Row).enactedOn = "2023-02-30"; })).toBe(1);
    expect(await fresh(() => { (rows("changeProposal")[0].after as Row).year = "2023"; })).toBe(0); // a numeric-string year is accepted
  });
});
