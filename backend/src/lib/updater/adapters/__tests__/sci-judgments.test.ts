import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fakePrisma } from "../../__tests__/fake-prisma";

// Story 5.11. Fixtures are hand-written (sci.gov.in refuses this VM): see __fixtures__/sci-judgments/README.md. No network.
const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/etl/queue", () => ({ redisConnection: { incr: async () => 1, expire: async () => 1 } }));
vi.mock("../../fetch", async (orig) => ({ ...(await orig<typeof import("../../fetch")>()), httpGet: http.get }));

import { applyProposals } from "../../apply/apply";
import { ImportInvalid } from "../../contract";
import { validate } from "../../rules";
import { runAdapter } from "../../run";
import type { Proposal, RawDoc } from "../../types";
import { LISTING_URL, pdfText, rowsOfHtml, sciJudgments } from "../sci-judgments";

const FX = join(__dirname, "../__fixtures__/sci-judgments");
const listing = readFileSync(join(FX, "listing.html"), "utf8");
const pdfBytes = new Uint8Array(readFileSync(join(FX, "judgment.pdf")));
const NOW = new Date("2026-12-18T06:20:00Z");
const PDF1 = "https://api.sci.gov.in/supremecourt/2021/12345/12345_2021_1_1501_60000_Judgement_04-Dec-2026.pdf";
const PDF3 = "https://www.sci.gov.in/supremecourt/2020/777/777_2020_2_1501_60002_Judgement.pdf";
const KNOWN = "4444_2019_1_1501_59000_Judgement_20-Nov-2026";
const COURT = { id: "sc", name: "Supreme Court of India" };
const importDoc = (): RawDoc => ({ key: "judgments", url: LISTING_URL, contentType: "application/json", body: sciJudgments.importBody!(listing) });
const seed = () => {
  fake.current = fakePrisma({ court: [COURT], externalId: [{ id: "x1", entityType: "case", entityId: "old", system: "sci", value: KNOWN }] } as never);
};
const rows = (n: string) => fake.current.rows(n);
const ENV = { OMNIROUTE_URL: "http://omniroute:20128/v1", OMNIROUTE_API_KEY: "k", OMNIROUTE_MODEL: "m" };
const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

beforeEach(() => { seed(); http.get.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); for (const k of Object.keys(ENV)) delete process.env[k]; });

describe("sci-judgments listing", () => {
  it("reads the results table by column name", () => {
    const r = rowsOfHtml(listing)!;
    expect(r).toHaveLength(5);
    expect(r[0]).toEqual({
      diaryNo: "12345/2021", caseNo: "W.P.(C) No. 000099 / 2021", parties: "STATE OF EXAMPLE vs UNION OF INDIA", judges: 5,
      dateDecided: "2026-12-04", citation: "2026 INSC 1101", pdfUrl: PDF1,
    });
    expect(r.map((x) => x.judges)).toEqual([5, 2, null, 7, 5]);
    expect(r[2]).toMatchObject({ dateDecided: null, pdfUrl: PDF3 }); // relative link resolved; no date in "Judgment"
    expect(r[4].pdfUrl).toBeNull();
  });

  it("a page without the table (the search form, a CAPTCHA) is no table; an import of it is refused", () => {
    const form = "<html><form><input name='siwp_captcha_value'></form><table><tr><td>Login</td></tr></table></html>";
    expect(rowsOfHtml(form)).toBeNull();
    expect(() => sciJudgments.importBody!(form)).toThrow(ImportInvalid);
  });

  it("the stored doc keeps no advocate, no 'Judgment By' and no contact detail", () => {
    const body = importDoc().body;
    expect(body).not.toMatch(/98765|example\.com|SHARMA|ADV\./);
    expect(Object.keys(JSON.parse(body).rows[0]).sort()).toEqual(["caseNo", "citation", "dateDecided", "diaryNo", "judges", "parties", "pdfUrl"]);
  });
});

describe("sci-judgments parse (AC 2–5)", () => {
  it("5-judge bench included, 2-judge bench excluded, known and PDF-less judgments skipped, missing metadata uses the AI fallback", async () => {
    const ps = await sciJudgments.parse(importDoc());
    expect(ps.map((p) => p.matchKey)).toEqual(["sci:12345_2021_1_1501_60000_Judgement_04-Dec-2026", "sci:777_2020_2_1501_60002_Judgement"]);
    const [five, unknown] = ps;
    expect(five).toMatchObject({
      entityType: "case", op: "create", sourceUrl: PDF1,
      after: { name: "STATE OF EXAMPLE vs UNION OF INDIA", citation: "2026 INSC 1101", year: 2026, dateDecided: "2026-12-04", benchSize: 5, pdfUrl: PDF1 },
    });
    expect(five.ai).toEqual([{ kind: "case", field: "summary", text: expect.stringContaining("5-judge bench") }]); // summary only
    expect(unknown.after).toMatchObject({ benchSize: null, dateDecided: null, year: null, citation: "T.C.(C) No. 000041 / 2020" });
    expect(unknown.ai!.map((a) => a.kind)).toEqual(["case", "judgment"]);
    expect(sciJudgments.countItems!(importDoc())).toBe(5); // the zero-items check counts every listed judgment
  });

  it("rules: a bench under 5, a future date or a year that disagrees with the date is a failed check", () => {
    const p = (after: Record<string, unknown>): Proposal => ({ entityType: "case", op: "create", matchKey: "sci:x", sourceUrl: PDF1, after: { name: "A vs B", pdfUrl: PDF1, ...after } });
    const ctx = { now: NOW };
    expect(validate(p({ benchSize: 5, dateDecided: "2026-12-04", year: 2026 }), ctx)).toEqual([]);
    expect(validate(p({ benchSize: 3 }), ctx)).toEqual(["bench_below_five"]);
    expect(validate(p({ dateDecided: "2027-01-01", year: 2027 }), ctx)).toEqual(["date_future"]);
    expect(validate(p({ dateDecided: "2026-12-04", year: 2025 }), ctx)).toEqual(["year_mismatch"]);
  });
});

describe("sci-judgments fetch", () => {
  it("reads the PDF text of new candidates only (not the 2-judge, the known or the PDF-less row)", async () => {
    http.get.mockImplementation(async (url: string) => (url === LISTING_URL
      ? { key: url, url, body: listing, contentType: "text/html", status: 200 }
      : { key: url, url, body: "", bytes: pdfBytes, contentType: "application/pdf", status: 200 }));
    const [doc] = await sciJudgments.fetch();
    expect(http.get.mock.calls.map((c) => c[0])).toEqual([LISTING_URL, PDF1, PDF3]);
    expect(http.get.mock.calls[1][2]).toBe(true); // binary
    const r = JSON.parse(doc.body).rows;
    expect(r[0].text).toContain("CORAM: FIVE JUDGES");
    expect(r[1].text).toBeUndefined();
    const [five] = await sciJudgments.parse(doc);
    expect(five.ai![0].text).toContain("IN THE SUPREME COURT OF INDIA"); // the model reads the judgment, not the listing line
  });

  it("a PDF that fails to download or parse leaves the listing line as the AI text", async () => {
    http.get.mockImplementation(async (url: string) => {
      if (url === LISTING_URL) return { key: url, url, body: listing, contentType: "text/html", status: 200 };
      if (url === PDF1) throw new Error("GET failed: HTTP 404");
      return { key: url, url, body: "", bytes: new TextEncoder().encode("not a pdf"), contentType: "application/pdf", status: 200 };
    });
    const ps = await sciJudgments.parse((await sciJudgments.fetch())[0]);
    expect(ps).toHaveLength(2);
    expect(ps[0].ai![0].text).toContain("Diary No. 12345/2021");
  });

  it("pdfText reads a real PDF", async () => {
    expect(await pdfText(pdfBytes)).toContain("Judgment delivered on 4 December 2026");
  });
});

describe("sci-judgments end to end", () => {
  it("AI off: every proposal waits for review with its AI fields pending; the applier refuses an unknown bench", async () => {
    const r = await runAdapter(sciJudgments, { docs: [importDoc()], now: NOW, trigger: "import" });
    expect(r.status).toBe("applied"); // nothing clean to apply: all held individually
    const ps = rows("changeProposal");
    expect(ps).toHaveLength(2);
    for (const p of ps) expect(p).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["ai_review"], aiPending: true, aiGenerated: false, after: { summary: null } });

    const unknown = ps.find((p) => (p.after as { benchSize: unknown }).benchSize === null)!;
    const res = await applyProposals([unknown.id], { status: "APPROVED", reviewedBy: "admin" });
    expect(res.failed).toEqual([unknown.id]);
    expect(rows("changeProposal").find((p) => p.id === unknown.id)).toMatchObject({ status: "FAILED", reviewNote: expect.stringContaining("bench size unknown") });
    expect(rows("landmarkCase")).toHaveLength(0);
  });

  it("approving a 5-judge judgment creates the LandmarkCase with provenance; the next run does not propose it again", async () => {
    await runAdapter(sciJudgments, { docs: [importDoc()], now: NOW, trigger: "import" });
    const five = rows("changeProposal").find((p) => (p.after as { benchSize: unknown }).benchSize === 5)!;
    const res = await applyProposals([five.id], { status: "APPROVED", reviewedBy: "admin" });
    expect(res.applied).toEqual([five.id]);
    const [c] = rows("landmarkCase");
    expect(c).toMatchObject({
      name: "STATE OF EXAMPLE vs UNION OF INDIA", year: 2026, benchSize: 5, pdfUrl: PDF1, courtId: "sc", citation: "2026 INSC 1101",
      summary: "", significance: "Decided by a 5-judge Constitution Bench of the Supreme Court.",
    });
    expect((c.dateDecided as Date).toISOString().slice(0, 10)).toBe("2026-12-04");
    expect(rows("externalId")).toContainEqual(expect.objectContaining({ entityType: "case", entityId: c.id, system: "sci", value: "12345_2021_1_1501_60000_Judgement_04-Dec-2026" }));
    expect(rows("dataProvenance")).toContainEqual(expect.objectContaining({ entityType: "case", entityId: c.id, rawData: expect.objectContaining({ sourceUrl: PDF1 }) }));

    expect((await sciJudgments.parse(importDoc())).map((p) => p.matchKey)).toEqual(["sci:777_2020_2_1501_60002_Judgement"]);
  });

  it("AI on: the judgment request fills bench and date (aiGenerated); the applier still refuses a bench under 5", async () => {
    Object.assign(process.env, ENV);
    vi.stubGlobal("fetch", vi.fn(async (_u: unknown, init: { body: string }) => (init.body.includes("number of judges")
      ? reply('{"benchSize": 3, "dateDecided": "2026-12-10"}') : reply("A plain summary."))));
    await runAdapter(sciJudgments, { docs: [importDoc()], now: NOW, trigger: "import" });
    const filled = rows("changeProposal").find((p) => p.matchKey === "sci:777_2020_2_1501_60002_Judgement")!;
    expect(filled).toMatchObject({ status: "NEEDS_REVIEW", aiGenerated: true, aiPending: false, after: { benchSize: 3, dateDecided: "2026-12-10", summary: "A plain summary." } });
    expect((await applyProposals([filled.id], { status: "APPROVED" })).failed).toEqual([filled.id]);
    expect(rows("landmarkCase")).toHaveLength(0);
  });
});
