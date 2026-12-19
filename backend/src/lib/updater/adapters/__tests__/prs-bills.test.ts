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
import { RobotsDisallowedError } from "../../fetch";
import { prepareRules, validate } from "../../rules";
import { runAdapter } from "../../run";
import type { Proposal, RawDoc } from "../../types";
import { billKey, billUrl, inScope, isBackward, listingOf, MAX_PAGES, needsPage, pageOf, pickPages, prsBills, statusOf, typeOf, ymdOf, type ListRow } from "../prs-bills";

type Row = Record<string, unknown>;
const NOW = new Date("2026-12-18T05:15:00Z");
const FX = join(__dirname, "../__fixtures__/prs-bills");
const LISTING = readFileSync(join(FX, "billtrack.html"), "utf8");
const PAGE = readFileSync(join(FX, "the-tribunals-reforms-bill-2026.html"), "utf8");
const SLUG = "the-tribunals-reforms-bill-2026";
const ROW: ListRow = { slug: SLUG, title: "The Tribunals Reforms Bill, 2026", label: "Passed" };
/** The saved page as it stood before Rajya Sabha passed the bill: its last step (the Rajya Sabha "Passed" entry) removed. */
const LS_ONLY = PAGE.replace(/<li>\s*<div class="entity entity-field-collection-item[^"]*entity-bg">[\s\S]*?<\/li>/, "");
const PDF = "https://prsindia.org/files/bills_acts/bills_parliament/2026/Tribunals_Reforms_Bill_2026.pdf";
const doc = (html = PAGE, row = ROW, stored: string | null = null): RawDoc => ({ key: `bill:${row.slug}`, url: billUrl(row.slug), contentType: "application/json", body: JSON.stringify({ ...pageOf(html, row, billUrl(row.slug)), stored }) });
const seed = (o: Record<string, Row[]> = {}) => { fake.current = fakePrisma(o as never); };
const rows = (n: string) => fake.current.rows(n);
const storedBill = (status: string) => seed({
  bill: [{ id: "b1", title: "The Tribunals Reforms Bill, 2026", type: "bill", introducedIn: "Lok Sabha", introducedOn: new Date("2026-08-10"), status, summary: null, ministry: "Law and Justice", fullTextUrl: PDF }],
  externalId: [{ id: "e1", entityType: "bill", entityId: "b1", system: "prs-bill", value: SLUG }],
});
beforeEach(() => { seed(); http.get.mockReset(); delete process.env.OMNIROUTE_URL; });

describe("listing and bill page", () => {
  it("reads every listing row and keeps Parliament bills titled 2024 or later", () => {
    const all = listingOf(LISTING);
    expect(all).toHaveLength(20); // the "Earlier Lok Pal Bills" row has no status but is still a row
    expect(all.filter(inScope).map((r) => r.slug)).toEqual([
      "the-delimitation-second-bill-2026", SLUG, "the-indian-statistical-institute-bill-2026", "the-delimitation-bill-2026",
      "the-constitution-131st-amendment-bill-2026", "the-corporate-laws-amendment-bill-2026", "the-securities-markets-code-2025",
      "the-bharatiya-vayuyan-vidheyak-2024",
    ]); // not: Rules, Ordinances, Drafts, Model Act, bills before 2024
    expect(() => listingOf("<html><body>maintenance</body></html>")).toThrow(/layout changed/);
  });

  it("reduces a bill page to its title, Ministry, dated steps, description and Bill Text link", () => {
    const p = pageOf(PAGE, ROW, billUrl(SLUG));
    expect(p).toMatchObject({
      slug: SLUG, title: "The Tribunals Reforms Bill, 2026", ministry: "Law and Justice",
      events: [{ action: "Introduced", house: "Lok Sabha", date: "2026-08-10" }, { action: "Passed", house: "Lok Sabha", date: "2026-08-10" }, { action: "Passed", house: "Rajya Sabha", date: "2026-08-11" }],
      billTextUrl: "https://prsindia.org/files/bills_acts/bills_parliament/2026/Tribunals_Reforms_Bill_2026.pdf",
    });
    expect(p.description).toMatch(/^The Tribunals Reforms Bill, 2026 was introduced in Lok Sabha on August 10, 2026\./);
    expect(p.description).not.toMatch(/DISCLAIMER/);
    expect(() => pageOf("<html></html>", ROW, billUrl(SLUG))).toThrow(/no title/);
  });

  it("derives the status from the steps and PRS's final labels", () => {
    const p = pageOf(PAGE, ROW, billUrl(SLUG));
    expect(statusOf(p)).toBe("passed");
    expect(statusOf({ ...pageOf(LS_ONLY, ROW, billUrl(SLUG)), label: "Pending" })).toBe("passed-ls");
    expect(statusOf({ ...p, label: "In Committee", events: p.events.slice(0, 1) })).toBe("committee");
    expect(statusOf({ ...p, label: "Pending", events: p.events.slice(0, 1) })).toBe("introduced");
    expect(statusOf({ ...p, label: "Introduced-Negatived" })).toBe("negatived");
    expect(statusOf({ ...p, label: "Lapsed" })).toBe("lapsed");
  });

  it("dates, types and the status order", () => {
    expect([ymdOf("Aug 10, 2026"), ymdOf("Sept 3, 2025"), ymdOf("Feb 30, 2026"), ymdOf("soon")]).toEqual(["2026-08-10", "2025-09-03", null, null]);
    expect(typeOf("The Constitution (132nd Amendment) Bill, 2026")).toBe("constitutional");
    expect(typeOf("The Appropriation (No. 2) Bill, 2026")).toBe("money");
    expect(typeOf("The Finance Bill, 2026")).toBe("finance");
    expect(typeOf("The Tribunals Reforms Bill, 2026")).toBe("bill");
    expect([isBackward("introduced", "passed-ls"), isBackward("passed-ls", "passed"), isBackward("committee", "lapsed")]).toEqual([false, false, false]);
    expect([isBackward("passed", "passed-ls"), isBackward("passed-ls", "passed-rs"), isBackward("lapsed", "passed"), isBackward("passed-ls", "committee")]).toEqual([true, true, true, true]);
    expect(isBackward("hand-written status", "introduced")).toBe(false);
  });
});

describe("fetch", () => {
  const page = (slug: string) => PAGE.replaceAll(SLUG, slug);
  beforeEach(() => { http.get.mockImplementation(async (url: string) => ({ body: url.endsWith("/billtrack") ? LISTING : page(url.split("/").pop()!) })); });

  it("reads the listing and the page of every new bill, reduced", async () => {
    const docs = await prsBills.fetch();
    expect(http.get.mock.calls.map((c) => c[0])).toEqual(["https://prsindia.org/billtrack", ...listingOf(LISTING).filter(inScope).map((r) => billUrl(r.slug))]);
    expect(docs).toHaveLength(8);
    expect(Object.keys(JSON.parse(docs[1].body)).sort()).toEqual(["billTextUrl", "description", "events", "label", "ministry", "slug", "stored", "title"]);
  });

  it("skips settled bills the listing agrees with; reads one whose status can still move", async () => {
    expect(needsPage(ROW, "passed")).toBe(false);
    expect(needsPage(ROW, "enacted")).toBe(false);
    expect(needsPage({ ...ROW, label: "Withdrawn" }, "passed")).toBe(true);
    expect(needsPage({ ...ROW, label: "Pending" }, "passed-ls")).toBe(true);
    storedBill("passed");
    const docs = await prsBills.fetch();
    expect(docs.map((d) => d.key)).not.toContain(`bill:${SLUG}`);
    expect(docs).toHaveLength(7);
  });

  it(`reads at most ${MAX_PAGES} bill pages a run`, async () => {
    const many = Array.from({ length: MAX_PAGES + 5 }, (_, i) => `<div class="views-row"><div class="views-field views-field-title-field"><a href="/billtrack/b-${i}-bill-2026">The B ${i} Bill, 2026</a></div><div class="views-field views-field-field-bill-status"><span>Pending</span></div></div>`).join("");
    http.get.mockImplementation(async (url: string) => ({ body: url.endsWith("/billtrack") ? `<div id="parliament_view">${many}</div>` : PAGE }));
    expect(await prsBills.fetch()).toHaveLength(MAX_PAGES);
  });

  it("bills past the cap are read on the next run: never-read pages first, then a daily rotation", async () => {
    const due = Array.from({ length: MAX_PAGES + 5 }, (_, i) => ({ slug: `b-${i}` }));
    const day1 = new Date("2026-12-18T05:15:00Z"), day2 = new Date("2026-12-19T05:15:00Z");
    // Run 1: nothing read yet: the first 60. Run 2: those 60 have snapshots, so the 5 never read come first.
    const first = pickPages(due, new Set(), day1).map((r) => r.slug);
    expect(first).toEqual(due.slice(0, MAX_PAGES).map((r) => r.slug));
    const second = pickPages(due, new Set(first), day2).map((r) => r.slug);
    expect(second.slice(0, 5)).toEqual(["b-60", "b-61", "b-62", "b-63", "b-64"]);
    // Every page has been read: the rotation moves by a day's worth, so all are read within two days.
    const all = new Set(due.map((r) => r.slug));
    const d1 = pickPages(due, all, day1).map((r) => r.slug), d2 = pickPages(due, all, day2).map((r) => r.slug);
    expect(new Set([...d1, ...d2]).size).toBe(due.length);
  });

  it("does not read a page while a proposal about the bill waits for review; warns about stored bills off the listing", async () => {
    rows("changeProposal").push({ id: "c", source: "prs-bills", matchKey: `prs-bill:${SLUG}`, op: "create", status: "NEEDS_REVIEW" } as never);
    rows("externalId").push({ id: "x", entityType: "bill", entityId: "gone-from-list", system: "prs-bill", value: "an-old-bill-2025" } as never);
    rows("bill").push({ id: "gone-from-list", status: "introduced" } as never);
    const docs = await prsBills.fetch();
    expect(docs.map((d) => d.key)).not.toContain(`bill:${SLUG}`);
    expect(docs).toHaveLength(7);
  });

  it("skips a failing bill page, stops on a robots refusal or 429, fails when no page can be read", async () => {
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith("/billtrack")) return { body: LISTING };
      if (url.endsWith(SLUG)) throw Object.assign(new Error("HTTP 404"), { httpStatus: 404 });
      return { body: page(url.split("/").pop()!) };
    });
    expect(await prsBills.fetch()).toHaveLength(7);
    http.get.mockImplementation(async (url: string) => { if (url.endsWith("/billtrack")) return { body: LISTING }; throw Object.assign(new Error("HTTP 429"), { httpStatus: 429 }); });
    await expect(prsBills.fetch()).rejects.toThrow(/429/); // nothing read yet
    let n = 0; // 429 after two pages: the run keeps those two and stops asking
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith("/billtrack")) return { body: LISTING };
      if (++n > 2) throw Object.assign(new Error("HTTP 503"), { httpStatus: 503 });
      return { body: page(url.split("/").pop()!) };
    });
    expect(await prsBills.fetch()).toHaveLength(2);
    expect(n).toBe(3);
    http.get.mockImplementation(async (url: string) => { if (url.endsWith("/billtrack")) return { body: LISTING }; throw Object.assign(new Error("HTTP 403"), { httpStatus: 403 }); });
    await expect(prsBills.fetch()).rejects.toMatchObject({ httpStatus: 403 }); // the worker's fetch-refused path, not swallowed
    http.get.mockImplementation(async (url: string) => { if (url.endsWith("/billtrack")) return { body: LISTING }; throw new RobotsDisallowedError(url); });
    await expect(prsBills.fetch()).rejects.toThrow(RobotsDisallowedError);
    http.get.mockImplementation(async (url: string) => { if (url.endsWith("/billtrack")) return { body: LISTING }; throw new Error("HTTP 500"); });
    await expect(prsBills.fetch()).rejects.toThrow(/none of 8 bill pages/);
  });
});

describe("parse and run (AC 4)", () => {
  it("new bill: a create with the page's facts and an AI summary request, always reviewed, summary pending", async () => {
    const [p] = await prsBills.parse(doc());
    expect(p).toMatchObject({
      entityType: "bill", op: "create", matchKey: `prs-bill:${SLUG}`, sourceUrl: billUrl(SLUG),
      after: { title: "The Tribunals Reforms Bill, 2026", type: "bill", introducedIn: "Lok Sabha", introducedOn: "2026-08-10", status: "passed", ministry: "Law and Justice",
        fullTextUrl: "https://prsindia.org/files/bills_acts/bills_parliament/2026/Tribunals_Reforms_Bill_2026.pdf" },
      ai: [{ kind: "bill", field: "summary" }],
    });
    expect(p.after).not.toHaveProperty("summary");
    expect(p.ai![0].text).toMatch(/^The Tribunals Reforms Bill, 2026\n\nThe Tribunals Reforms Bill, 2026 was introduced/);

    const res = await runAdapter(prsBills, { now: NOW, docs: [doc()] });
    expect(res.counts.review).toBe(1);
    const cp = rows("changeProposal")[0];
    expect(cp).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["ai_review"], aiPending: true, aiGenerated: false });
    expect((cp.after as Row).summary).toBeNull(); // AI off: a reviewer can write one

    expect((await applyProposals([cp.id as string], { status: "APPROVED" })).applied).toEqual([cp.id]);
    expect(rows("bill")).toEqual([expect.objectContaining({ title: "The Tribunals Reforms Bill, 2026", status: "passed", summary: null, introducedOn: new Date("2026-08-10T00:00:00Z") })]);
    expect(rows("externalId")).toEqual([expect.objectContaining({ entityType: "bill", system: "prs-bill", value: SLUG, entityId: rows("bill")[0].id })]);
    expect(rows("dataProvenance")[0]).toMatchObject({ entityType: "bill", entityId: rows("bill")[0].id, rawData: { sourceUrl: billUrl(SLUG) } });
  });

  it("a page without a description still goes to review (title-only AI request); one without an Introduced step is skipped", async () => {
    const plain = PAGE.replace(/<div class="field field-name-body[\s\S]*?<div class="relevant_links_block">/, '<div class="relevant_links_block">');
    const [p] = await prsBills.parse(doc(plain));
    expect(p.ai).toEqual([{ kind: "bill", field: "summary", text: "The Tribunals Reforms Bill, 2026" }]);
    await runAdapter(prsBills, { now: NOW, docs: [doc(plain)] });
    expect(rows("changeProposal")[0]).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["ai_review"] });
    const noIntro = PAGE.replace(/<li>\s*<div class="entity entity-field-collection-item[\s\S]*?<\/li>/, "");
    expect(await prsBills.parse(doc(noIntro))).toEqual([]);
  });

  it("status advance: a stored bill passed by Lok Sabha moves to passed and applies on its own", async () => {
    storedBill("passed-ls");
    const [p] = await prsBills.parse(doc());
    expect(p).toEqual({ entityType: "bill", op: "update", matchKey: `prs-bill:${SLUG}`, entityId: "b1", after: { title: "The Tribunals Reforms Bill, 2026", status: "passed", ministry: "Law and Justice", fullTextUrl: PDF }, sourceUrl: billUrl(SLUG) });
    const res = await runAdapter(prsBills, { now: NOW, docs: [doc(PAGE, ROW, "passed-ls")] }); // one stored bill: not held (maxUpdateRatio 1)
    expect(res.counts.applied).toBe(1);
    expect(rows("bill")[0].status).toBe("passed");
  });

  it("backward status rejected: a stored passed bill read as passed by Lok Sabha only waits for a human", async () => {
    storedBill("passed");
    const res = await runAdapter(prsBills, { now: NOW, docs: [doc(LS_ONLY, { ...ROW, label: "Pending" })] });
    expect(res.counts.applied).toBe(0);
    expect(rows("changeProposal")[0]).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["status_backward"] });
    expect(rows("bill")[0].status).toBe("passed");
  });

  it("an unchanged status is not proposed", async () => {
    storedBill("passed");
    const res = await runAdapter(prsBills, { now: NOW, docs: [doc()] });
    expect(res.counts.unchanged).toBe(1);
    expect(rows("changeProposal")).toEqual([]);
  });
});

const prop = (after: Row, op: Proposal["op"] = "update", entityId: string | null = "b1"): Proposal => ({ entityType: "bill", op, matchKey: `prs-bill:${SLUG}`, ...(entityId ? { entityId } : {}), after, sourceUrl: billUrl(SLUG) });
const check = async (x: Proposal) => validate(x, { now: NOW, extra: await prepareRules([x], { now: NOW }) });
const queued = (id: string, x: Proposal) => ({ id, runId: "r", source: "prs-bills", status: "NEEDS_REVIEW", failedChecks: [], appliedAt: null, person: null, reviewNote: null, reviewedBy: null, batchId: null, ...x });

describe("bill rules and applier", () => {
  it("rules: blank title, backward status", async () => {
    storedBill("passed-ls");
    expect(await check(prop({ title: "  ", type: "bill", introducedIn: "Lok Sabha", introducedOn: null, status: "introduced", ministry: null, fullTextUrl: null }, "create", null))).toEqual(["title_empty"]);
    expect(await check(prop({ status: "committee" }))).toEqual(["status_backward"]);
    expect(await check(prop({ status: "passed-rs" }))).toEqual(["status_backward"]);
    expect(await check(prop({ status: "passed" }))).toEqual([]);
  });

  it("an older status approved after a later one applied is refused; undo restores the stored one", async () => {
    storedBill("passed-ls");
    rows("updateRun").push({ id: "r", startedAt: NOW } as never);
    rows("changeProposal").push(queued("c1", prop({ status: "passed" })) as never);
    expect((await applyProposals(["c1"], { status: "APPROVED" })).applied).toEqual(["c1"]);
    rows("changeProposal").push(queued("c0", prop({ status: "passed-ls" })) as never);
    expect((await applyProposals(["c0"], { status: "APPROVED" })).failed).toEqual(["c0"]);
    await undo("c1", "kush");
    expect(rows("bill")[0].status).toBe("passed-ls");
  });

  it("undo of a create deletes the bill and its PRS id", async () => {
    await runAdapter(prsBills, { now: NOW, docs: [doc()] });
    const id = rows("changeProposal")[0].id as string;
    await applyProposals([id], { status: "APPROVED", reviewedBy: "kush" });
    await undo(id, "kush");
    expect(rows("bill")).toEqual([]);
    expect(rows("externalId")).toEqual([]);
  });
});

describe("review patches: one create per bill, stored bills, overrides", () => {
  const ONE = `<div id="parliament_view"><div class="views-row"><div class="views-field views-field-title-field"><a href="/billtrack/${SLUG}">The Tribunals Reforms Bill, 2026</a></div><div class="views-field views-field-field-bill-status"><span>Pending</span></div></div></div>`;
  let page = LS_ONLY;
  beforeEach(() => { page = LS_ONLY; http.get.mockImplementation(async (url: string) => ({ body: url.endsWith("/billtrack") ? ONE : page })); });
  const run = (day: number) => runAdapter(prsBills, { now: new Date(Date.UTC(2026, 11, 18 + day, 5, 15)) });
  const proposals = () => rows("changeProposal").map((p) => [p.op, (p.after as Row).status, p.status]);

  it("a page that changes while the create waits makes no second create; after approval the next run brings the status up to date", async () => {
    await run(0);
    expect(proposals()).toEqual([["create", "passed-ls", "NEEDS_REVIEW"]]);
    page = PAGE; // Rajya Sabha passes it meanwhile
    await run(1);
    expect(proposals()).toEqual([["create", "passed-ls", "NEEDS_REVIEW"]]); // page not read while the create waits
    await applyProposals([rows("changeProposal")[0].id as string], { status: "APPROVED" });
    await run(2);
    expect(rows("bill")[0].status).toBe("passed");
    expect(proposals()).toEqual([["create", "passed-ls", "APPROVED"], ["update", "passed", "AUTO_APPLIED"]]);
  });

  it("a rejected create is not proposed again unless the page changes", async () => {
    await run(0);
    Object.assign(rows("changeProposal")[0], { status: "REJECTED" });
    await run(1);
    expect(rows("changeProposal")).toHaveLength(1);
    page = PAGE;
    await run(2);
    expect(proposals()).toEqual([["create", "passed-ls", "REJECTED"], ["create", "passed", "NEEDS_REVIEW"]]);
  });

  it("a Bill stored before the feed with the same title: an attach update for review, the PRS id saved on approval", async () => {
    seed({ bill: [{ id: "old", title: "the tribunals reforms bill 2026", type: "ordinary", introducedIn: "Lok Sabha", introducedOn: null, status: "introduced", summary: "Seeded text.", ministry: null, fullTextUrl: null }] });
    expect(billKey("The Tribunals Reforms Bill, 2026")).toBe(billKey("the tribunals reforms bill 2026"));
    await runAdapter(prsBills, { now: NOW, docs: [doc()] });
    const cp = rows("changeProposal")[0];
    expect(cp).toMatchObject({ op: "update", entityId: "old", status: "NEEDS_REVIEW", failedChecks: ["possible_duplicate"] });
    await applyProposals([cp.id as string], { status: "APPROVED" });
    expect(rows("bill")).toHaveLength(1);
    expect(rows("bill")[0]).toMatchObject({ id: "old", status: "passed", summary: "Seeded text." });
    expect(rows("externalId")).toEqual([expect.objectContaining({ entityType: "bill", entityId: "old", value: SLUG })]);
  });

  it("a create whose title matches two stored Bills waits for review as possible_duplicate", async () => {
    const b = (id: string) => ({ id, title: "The Tribunals Reforms Bill, 2026", type: "bill", introducedIn: "Lok Sabha", status: "introduced" });
    seed({ bill: [b("x1"), b("x2")] });
    const [p] = await prsBills.parse(doc());
    expect(p.op).toBe("create");
    expect(await check(p)).toEqual(["possible_duplicate"]);
  });

  it("an approved status_backward correction applies; an unflagged backward update is still refused", async () => {
    storedBill("passed");
    rows("updateRun").push({ id: "r", startedAt: NOW } as never);
    rows("changeProposal").push({ ...queued("c1", prop({ status: "passed-ls" })), failedChecks: ["status_backward"] } as never);
    expect((await applyProposals(["c1"], { status: "APPROVED" })).applied).toEqual(["c1"]);
    expect(rows("bill")[0].status).toBe("passed-ls");
    rows("changeProposal").push(queued("c2", prop({ status: "committee" })) as never);
    expect((await applyProposals(["c2"], { status: "APPROVED" })).failed).toEqual(["c2"]);
    expect(rows("changeProposal").find((x) => x.id === "c2")!.reviewNote).toMatch(/cannot move back/);
  });

  it("the applier refuses an edited create with an unknown status or type, and an update with a blank title", async () => {
    seed({ updateRun: [{ id: "r", startedAt: NOW }] });
    const create = (after: Row) => prop({ title: "The X Bill, 2026", type: "bill", introducedIn: "Lok Sabha", introducedOn: null, status: "introduced", ministry: null, fullTextUrl: null, ...after }, "create", null);
    rows("changeProposal").push(queued("s", create({ status: "passed-both" })) as never, queued("t", create({ type: "ordinary" })) as never);
    expect((await applyProposals(["s", "t"], { status: "APPROVED" })).failed.sort()).toEqual(["s", "t"]);
    expect(rows("changeProposal").map((x) => x.reviewNote).sort()).toEqual(["bill: unknown status passed-both", "bill: unknown type ordinary"]);
    storedBill("passed");
    rows("updateRun").push({ id: "r", startedAt: NOW } as never);
    rows("changeProposal").push(queued("u", prop({ title: " ", status: "passed" })) as never);
    expect((await applyProposals(["u"], { status: "APPROVED" })).failed).toEqual(["u"]);
    expect(rows("changeProposal").find((x) => x.id === "u")!.reviewNote).toBe("bill: empty title");
  });

  it("a PRS id left pointing at a deleted Bill is re-pointed by the next create", async () => {
    seed({ updateRun: [{ id: "r", startedAt: NOW }], externalId: [{ id: "e1", entityType: "bill", entityId: "gone", system: "prs-bill", value: SLUG }] });
    rows("changeProposal").push(queued("c", prop({ title: "The Tribunals Reforms Bill, 2026", type: "bill", introducedIn: "Lok Sabha", introducedOn: null, status: "passed", ministry: null, fullTextUrl: null }, "create", null)) as never);
    expect((await applyProposals(["c"], { status: "APPROVED" })).applied).toEqual(["c"]);
    expect(rows("externalId")).toEqual([expect.objectContaining({ id: "e1", entityId: rows("bill")[0].id })]);
  });
});
