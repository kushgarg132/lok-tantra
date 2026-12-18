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
import { billUrl, inScope, isBackward, listingOf, MAX_PAGES, needsPage, pageOf, prsBills, statusOf, typeOf, ymdOf, type ListRow } from "../prs-bills";

type Row = Record<string, unknown>;
const NOW = new Date("2026-12-18T05:15:00Z");
const FX = join(__dirname, "../__fixtures__/prs-bills");
const LISTING = readFileSync(join(FX, "billtrack.html"), "utf8");
const PAGE = readFileSync(join(FX, "the-tribunals-reforms-bill-2026.html"), "utf8");
const SLUG = "the-tribunals-reforms-bill-2026";
const ROW: ListRow = { slug: SLUG, title: "The Tribunals Reforms Bill, 2026", label: "Passed" };
/** The saved page as it stood before Rajya Sabha passed the bill: its last step (the Rajya Sabha "Passed" entry) removed. */
const LS_ONLY = PAGE.replace(/<li>\s*<div class="entity entity-field-collection-item[^"]*entity-bg">[\s\S]*?<\/li>/, "");
const doc = (html = PAGE, row = ROW): RawDoc => ({ key: `bill:${row.slug}`, url: billUrl(row.slug), contentType: "application/json", body: JSON.stringify(pageOf(html, row, billUrl(row.slug))) });
const seed = (o: Record<string, Row[]> = {}) => { fake.current = fakePrisma(o as never); };
const rows = (n: string) => fake.current.rows(n);
const storedBill = (status: string) => seed({
  bill: [{ id: "b1", title: "The Tribunals Reforms Bill, 2026", type: "bill", introducedIn: "Lok Sabha", introducedOn: new Date("2026-08-10"), status, summary: null, ministry: "Law and Justice", fullTextUrl: null }],
  // Four more bills of this feed: one status change is within the run guard's 25% of the feed's bills.
  externalId: ["", "-a", "-b", "-c", "-d"].map((x, i) => ({ id: `e${i}`, entityType: "bill", entityId: `b1${x}`, system: "prs-bill", value: `${SLUG}${x}` })),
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
    expect(Object.keys(JSON.parse(docs[1].body)).sort()).toEqual(["billTextUrl", "description", "events", "label", "ministry", "slug", "title"]);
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

  it("skips a failing bill page, stops on a robots refusal or 429, fails when no page can be read", async () => {
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith("/billtrack")) return { body: LISTING };
      if (url.endsWith(SLUG)) throw Object.assign(new Error("HTTP 404"), { httpStatus: 404 });
      return { body: page(url.split("/").pop()!) };
    });
    expect(await prsBills.fetch()).toHaveLength(7);
    http.get.mockImplementation(async (url: string) => { if (url.endsWith("/billtrack")) return { body: LISTING }; throw Object.assign(new Error("HTTP 429"), { httpStatus: 429 }); });
    await expect(prsBills.fetch()).rejects.toThrow(/429/);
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

  it("a page without a description gets no AI request; one without an Introduced step is skipped", async () => {
    const plain = PAGE.replace(/<div class="field field-name-body[\s\S]*?<div class="relevant_links_block">/, '<div class="relevant_links_block">');
    const [p] = await prsBills.parse(doc(plain));
    expect(p.ai).toBeUndefined();
    const noIntro = PAGE.replace(/<li>\s*<div class="entity entity-field-collection-item[\s\S]*?<\/li>/, "");
    expect(await prsBills.parse(doc(noIntro))).toEqual([]);
  });

  it("status advance: a stored bill passed by Lok Sabha moves to passed and applies on its own", async () => {
    storedBill("passed-ls");
    const [p] = await prsBills.parse(doc());
    expect(p).toEqual({ entityType: "bill", op: "update", matchKey: `prs-bill:${SLUG}`, entityId: "b1", after: { status: "passed" }, sourceUrl: billUrl(SLUG) });
    const res = await runAdapter(prsBills, { now: NOW, docs: [doc()] });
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

const prop = (after: Row, op: Proposal["op"] = "update", entityId: string | undefined = "b1"): Proposal => ({ entityType: "bill", op, matchKey: `prs-bill:${SLUG}`, entityId, after, sourceUrl: billUrl(SLUG) });
const check = async (x: Proposal) => validate(x, { now: NOW, extra: await prepareRules([x], { now: NOW }) });
const queued = (id: string, x: Proposal) => ({ id, runId: "r", source: "prs-bills", status: "NEEDS_REVIEW", failedChecks: [], appliedAt: null, person: null, reviewNote: null, reviewedBy: null, batchId: null, ...x });

describe("bill rules and applier", () => {
  it("rules: blank title, backward status", async () => {
    storedBill("passed-ls");
    expect(await check(prop({ title: "  ", type: "bill", introducedIn: "Lok Sabha", introducedOn: null, status: "introduced", ministry: null, fullTextUrl: null }, "create", undefined))).toEqual(["title_empty"]);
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
