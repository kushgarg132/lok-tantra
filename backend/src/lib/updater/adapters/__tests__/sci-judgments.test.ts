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
import { undo } from "../../apply/undo";
import { ImportInvalid } from "../../contract";
import { approve } from "../../review";
import { validate } from "../../rules";
import { runAdapter } from "../../run";
import type { Proposal, RawDoc } from "../../types";
import { isoDate, LISTING_URL, onSci, pdfText, rowsOfHtml, sciJudgments, stripCounsel } from "../sci-judgments";

const FX = join(__dirname, "../__fixtures__/sci-judgments");
const listing = readFileSync(join(FX, "listing.html"), "utf8");
const pdfBytes = new Uint8Array(readFileSync(join(FX, "judgment.pdf")));
const NOW = new Date("2026-12-18T06:20:00Z");
const PDF1 = "https://api.sci.gov.in/supremecourt/2021/12345/12345_2021_1_1501_60000_Judgement_04-Dec-2026.pdf";
const PDF3 = "https://www.sci.gov.in/supremecourt/2020/777/777_2020_2_1501_60002_Judgement.pdf";
const PDF7 = "https://api.sci.gov.in/supremecourt/2023/888/888_2023_3_1501_60020_Judgement_02-Dec-2026.pdf";
const K1 = "sci:12345/2021:2026-12-04", K3 = "sci:777/2020:777_2020_2_1501_60002_Judgement", K7 = "sci:888/2023:2026-12-02";
const COURT = { id: "sc", name: "Supreme Court of India" };
const importDoc = (key = "2026-12-01..2026-12-15"): RawDoc => ({ key, url: LISTING_URL, contentType: "application/json", body: sciJudgments.importBody!(listing) as string });
const seed = (o: Record<string, unknown[]> = {}) => {
  fake.current = fakePrisma({ court: [COURT], externalId: [{ id: "x1", entityType: "case", entityId: "old", system: "sci", value: "4444/2019:2026-11-20" }], ...o } as never);
};
const rows = (n: string) => fake.current.rows(n);
const byKey = (k: string) => rows("changeProposal").find((p) => p.matchKey === k)!;
const ENV = { OMNIROUTE_URL: "http://omniroute:20128/v1", OMNIROUTE_API_KEY: "k", OMNIROUTE_MODEL: "m" };
const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
const aiOn = (judgment: string) => {
  Object.assign(process.env, ENV);
  vi.stubGlobal("fetch", vi.fn(async (_u: unknown, init: { body: string }) => (init.body.includes("number of judges") ? reply(judgment) : reply("A plain summary."))));
};
const listingThenPdf = () => http.get.mockImplementation(async (url: string) => (url === LISTING_URL
  ? { key: url, url, body: listing, contentType: "text/html", status: 200 }
  : { key: url, url, body: "", bytes: pdfBytes, contentType: "application/pdf", status: 200 }));

beforeEach(() => { seed(); http.get.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); for (const k of Object.keys(ENV)) delete process.env[k]; });

describe("sci-judgments listing", () => {
  it("reads the results table by column name", () => {
    const r = rowsOfHtml(listing)!;
    expect(r).toHaveLength(8);
    expect(r[0]).toEqual({
      diaryNo: "12345/2021", caseNo: "W.P.(C) No. 000099 / 2021", parties: "STATE OF EXAMPLE vs UNION OF INDIA", judges: 5,
      dateDecided: "2026-12-04", citation: "2026 INSC 1101", pdfUrl: PDF1,
    });
    expect(r.map((x) => x.judges)).toEqual([5, 2, null, 7, 5, 5, 5, 5]); // <br>, <div>, commas, "and" and "&"
    expect(r[2]).toMatchObject({ dateDecided: null, citation: null, pdfUrl: PDF3 }); // relative link resolved; no neutral citation
    expect(r[4].pdfUrl).toBeNull();
    expect(r[6]).toMatchObject({ dateDecided: "2026-12-02", pdfUrl: PDF7 }); // date from the PDF file name
    expect(r[7].pdfUrl).toBeNull(); // a link off sci.gov.in
  });

  it("dates and hosts", () => {
    expect(isoDate("04-12-2026")).toBe("2026-12-04");
    expect(isoDate("x_Judgement_02-Dec-2026.pdf")).toBe("2026-12-02");
    expect(isoDate("31-02-2026")).toBeNull();
    expect(onSci("https://api.sci.gov.in/a.pdf")).toBe(true);
    expect(onSci("https://sci.gov.in.evil.org/a.pdf")).toBe(false);
    expect(onSci("javascript:alert(1)")).toBe(false);
  });

  it("a page without the table (the search form, a CAPTCHA) is refused, on import and on fetch", async () => {
    const form = "<html><form><input name='siwp_captcha_value'></form><table><tr><td>Login</td></tr></table></html>";
    expect(rowsOfHtml(form)).toBeNull();
    expect(() => sciJudgments.importBody!(form)).toThrow(ImportInvalid);
    http.get.mockResolvedValue({ key: LISTING_URL, url: LISTING_URL, body: form, contentType: "text/html", status: 200 });
    await expect(sciJudgments.fetch()).rejects.toThrow(/no judgments table/);
  });

  it("the stored doc keeps only candidate rows and the total: no other litigant, advocate or contact detail", () => {
    const doc = JSON.parse(importDoc().body);
    expect(doc.total).toBe(8);
    expect(doc.rows.map((r: { diaryNo: string }) => r.diaryNo)).toEqual(["12345/2021", "777/2020", "4444/2019", "12345/2021", "888/2023"]);
    expect(JSON.stringify(doc)).not.toMatch(/RAMESH|NO PDF|OFFSITE|98765|example\.com|SHARMA|ADV\./);
  });
});

describe("sci-judgments parse (AC 2–5)", () => {
  it("5-judge bench included, 2-judge excluded, known, repeated and PDF-less judgments skipped, missing metadata uses the AI fallback", async () => {
    const ps = await sciJudgments.parse(importDoc());
    expect(ps.map((p) => p.matchKey)).toEqual([K1, K3, K7]); // row 6 is a second PDF of row 1's judgment
    const [five, unknown] = ps;
    expect(five).toMatchObject({
      entityType: "case", op: "create", sourceUrl: PDF1,
      after: { name: "STATE OF EXAMPLE vs UNION OF INDIA", citation: "2026 INSC 1101", year: 2026, dateDecided: "2026-12-04", benchSize: 5, pdfUrl: PDF1 },
    });
    expect(five.ai).toEqual([{ kind: "case", field: "summary", text: expect.stringContaining("5-judge bench") }]); // summary only
    expect(unknown.after).toMatchObject({ benchSize: null, dateDecided: null, year: null, citation: null });
    expect(unknown.ai!.map((a) => a.kind)).toEqual(["case", "judgment"]);
    expect(sciJudgments.countItems!(importDoc())).toBe(8);
  });

  it("an open, rejected or bench-closed proposal is not proposed again", async () => {
    seed({ changeProposal: [
      { id: "o1", source: "sci-judgments", matchKey: K1, status: "NEEDS_REVIEW" },
      { id: "o3", source: "sci-judgments", matchKey: K3, status: "REJECTED" },
      { id: "o7", source: "sci-judgments", matchKey: K7, status: "FAILED", reviewNote: "bench < 5" },
    ] });
    expect(await sciJudgments.parse(importDoc())).toEqual([]);
    seed({ changeProposal: [{ id: "o7", source: "sci-judgments", matchKey: K7, status: "FAILED", reviewNote: "run interrupted" }] });
    expect((await sciJudgments.parse(importDoc())).map((p) => p.matchKey)).toEqual([K1, K3, K7]); // other failures come back
  });

  it("rules: a bench under 5, a future date or a year that disagrees with the date is a failed check", () => {
    const p = (after: Record<string, unknown>): Proposal => ({ entityType: "case", op: "create", matchKey: "sci:x", sourceUrl: PDF1, after: { name: "A vs B", pdfUrl: PDF1, ...after } });
    const ctx = { now: NOW };
    expect(validate(p({ benchSize: 5, dateDecided: "2026-12-04", year: 2026 }), ctx)).toEqual([]);
    expect(validate(p({ benchSize: 3 }), ctx)).toEqual(["bench_below_five"]);
    expect(validate(p({ dateDecided: "2027-01-01", year: 2027 }), ctx)).toEqual(["date_future"]);
    expect(validate(p({ dateDecided: "2026-12-04", year: 2025 }), ctx)).toEqual(["year_mismatch"]);
  });

  it("is import-only, with a key per import and no zero-items failure", () => {
    expect(sciJudgments).toMatchObject({ importOnly: true, expectsItems: false, importTypes: ["html"] });
    expect(sciJudgments.importKey).toMatch(/date range/);
  });
});

describe("sci-judgments fetch", () => {
  it("reads the PDF text of new candidates only (not the 2-judge, known, repeated or off-site rows)", async () => {
    listingThenPdf();
    const [doc] = await sciJudgments.fetch();
    expect(http.get.mock.calls.map((c) => c[0])).toEqual([LISTING_URL, PDF1, PDF3, PDF7]);
    expect(http.get.mock.calls[1][2]).toBe(true); // binary
    const r = JSON.parse(doc.body).rows;
    expect(r[0].text).toContain("Article 14 of the Constitution");
    const [five] = await sciJudgments.parse(doc);
    expect(five.ai![0].text).toContain("IN THE SUPREME COURT OF INDIA"); // the model reads the judgment, not the listing line
  }, 30_000);

  it("rows with an open or turned-down proposal are left out before the PDF cap", async () => {
    seed({ changeProposal: [{ id: "o1", source: "sci-judgments", matchKey: K1, status: "PENDING" }, { id: "o3", source: "sci-judgments", matchKey: K3, status: "REJECTED" }] });
    listingThenPdf();
    await sciJudgments.fetch();
    expect(http.get.mock.calls.map((c) => c[0])).toEqual([LISTING_URL, PDF7]);
  }, 30_000);

  it("a PDF that fails to download or parse leaves the listing line as the AI text", async () => {
    http.get.mockImplementation(async (url: string) => {
      if (url === LISTING_URL) return { key: url, url, body: listing, contentType: "text/html", status: 200 };
      if (url === PDF1) throw new Error("GET failed: HTTP 404");
      return { key: url, url, body: "", bytes: new TextEncoder().encode("not a pdf"), contentType: "application/pdf", status: 200 };
    });
    const ps = await sciJudgments.parse((await sciJudgments.fetch())[0]);
    expect(ps).toHaveLength(3);
    expect(ps[0].ai![0].text).toContain("Diary No. 12345/2021");
  }, 30_000);
});

describe("sci-judgments PDF text", () => {
  it("reads a real PDF in a worker, without the counsel block, a phone or an email", async () => {
    const t = await pdfText(pdfBytes);
    expect(t).toContain("Judgment delivered on 4 December 2026");
    expect(t).toContain("Article 14 of the Constitution");
    expect(t).not.toMatch(/Sharma|Nisha|AOR|Solicitor|98765|registry@example\.com/);
  }, 30_000);

  it("refuses a PDF over 10 MB, a parse error and a timeout", async () => {
    await expect(pdfText(new Uint8Array(10 * 1024 * 1024 + 1))).rejects.toThrow(/over/);
    await expect(pdfText(new TextEncoder().encode("not a pdf"))).rejects.toThrow();
    await expect(pdfText(pdfBytes, 1)).rejects.toThrow(/timed out/);
  }, 30_000);

  it("stripCounsel drops the appearances block and advocate lines", () => {
    const t = stripCounsel("IN THE SUPREME COURT OF INDIA\nFor the Appellant(s) Mr. A, Sr. Adv.\nMr. B\nFor the Respondent(s) Mr. C, AOR\nUPON hearing the counsel the Court made the following\nO R D E R\nThe appeal is allowed.\nMs. D, Advocate");
    expect(t).toBe("IN THE SUPREME COURT OF INDIA O R D E R The appeal is allowed.");
  });
});

describe("sci-judgments end to end", () => {
  it("AI off: every proposal waits for review; the applier refuses an unknown bench and a missing summary", async () => {
    const r = await runAdapter(sciJudgments, { docs: [importDoc()], now: NOW, trigger: "import" });
    expect(r.status).toBe("applied"); // nothing clean to apply: all held individually
    expect(rows("changeProposal")).toHaveLength(3);
    for (const p of rows("changeProposal")) expect(p).toMatchObject({ status: "NEEDS_REVIEW", failedChecks: ["ai_review"], aiPending: true, aiGenerated: false, after: { summary: null } });

    const res = await applyProposals([byKey(K3).id, byKey(K1).id], { status: "APPROVED", reviewedBy: "admin" });
    expect(res.failed.sort()).toEqual([byKey(K1).id, byKey(K3).id].sort());
    expect(byKey(K3).reviewNote).toContain("bench size unknown");
    expect(byKey(K1).reviewNote).toContain("write a summary");
    expect(rows("landmarkCase")).toHaveLength(0);
  });

  it("a reviewer writes the summary and fixes the bench as text: the case is created with provenance, and not proposed again", async () => {
    await runAdapter(sciJudgments, { docs: [importDoc()], now: NOW, trigger: "import" });
    await expect(approve(byKey(K1).id, "admin", { benchSize: "seven" }, undefined, { allowPending: true })).rejects.toThrow(/not editable: benchSize/);
    await approve(byKey(K1).id, "admin", { summary: "The Court held X.", benchSize: "7" }, undefined, { allowPending: true });
    const [c] = rows("landmarkCase");
    expect(c).toMatchObject({
      name: "STATE OF EXAMPLE vs UNION OF INDIA", year: 2026, benchSize: 7, pdfUrl: PDF1, courtId: "sc", citation: "2026 INSC 1101",
      summary: "The Court held X.", significance: "Decided by a 7-judge Constitution Bench of the Supreme Court.",
    });
    expect((c.dateDecided as Date).toISOString().slice(0, 10)).toBe("2026-12-04");
    expect(rows("externalId")).toContainEqual(expect.objectContaining({ entityType: "case", entityId: c.id, system: "sci", value: "12345/2021:2026-12-04" }));
    expect(rows("dataProvenance")).toContainEqual(expect.objectContaining({ entityType: "case", entityId: c.id, rawData: expect.objectContaining({ sourceUrl: PDF1 }) }));

    // A null bench and date take text too (the applier coerces the number).
    await approve(byKey(K3).id, "admin", { summary: "S.", benchSize: "5", dateDecided: "2026-11-30" }, undefined, { allowPending: true });
    expect(rows("landmarkCase").find((x) => x.pdfUrl === PDF3)).toMatchObject({ benchSize: 5, year: 2026 });

    expect(await sciJudgments.parse(importDoc())).toEqual([]); // two stored, K7 still open
  });

  it("a stored (seeded) case is attached, not duplicated; its undo keeps the case and clears only what was filled", async () => {
    seed({ landmarkCase: [{ id: "seeded", name: "State of Example v. Union of India", year: 2026, citation: null, courtId: "sc", summary: "Seeded summary.", significance: "s", benchSize: null, dateDecided: null, pdfUrl: null }] });
    await runAdapter(sciJudgments, { docs: [importDoc()], now: NOW, trigger: "import" });
    const id = byKey(K1).id;
    await approve(id, "admin", {}, undefined, { allowPending: true }); // no summary needed: the stored one stays
    expect(rows("landmarkCase")).toHaveLength(1);
    expect(rows("landmarkCase")[0]).toMatchObject({ id: "seeded", summary: "Seeded summary.", benchSize: 5, pdfUrl: PDF1 });
    expect(rows("externalId")).toContainEqual(expect.objectContaining({ entityId: "seeded", system: "sci", value: "12345/2021:2026-12-04" }));

    await undo(id, "admin");
    expect(rows("landmarkCase")).toEqual([expect.objectContaining({ id: "seeded", summary: "Seeded summary.", benchSize: null, pdfUrl: null, dateDecided: null })]);
    expect(rows("externalId").some((e) => e.entityId === "seeded")).toBe(false);
  });

  it("AI on: a bench read as under 5 closes the proposal (FAILED, bench < 5); it is never proposed again", async () => {
    aiOn('{"benchSize": 3, "dateDecided": "2026-12-10"}');
    await runAdapter(sciJudgments, { docs: [importDoc()], now: NOW, trigger: "import" });
    expect(byKey(K3)).toMatchObject({ status: "FAILED", reviewNote: "bench < 5", aiGenerated: true, after: { benchSize: 3 } });
    expect(byKey(K3).failedChecks).toContain("bench_below_five");
    expect(byKey(K1)).toMatchObject({ status: "NEEDS_REVIEW", after: { summary: "A plain summary." } });
    expect((await sciJudgments.parse(importDoc())).map((p) => p.matchKey)).toEqual([]);
  });

  it("AI later (pending fill): a bench read as under 5 closes the proposal too", async () => {
    await runAdapter(sciJudgments, { docs: [importDoc()], now: NOW, trigger: "import" });
    expect(byKey(K3)).toMatchObject({ status: "NEEDS_REVIEW", aiPending: true });
    aiOn('{"benchSize": 2, "dateDecided": "2026-12-10"}');
    await runAdapter(sciJudgments, { docs: [importDoc()], now: NOW, trigger: "import" }); // same doc: only the pending fill runs
    expect(byKey(K3)).toMatchObject({ status: "FAILED", reviewNote: "bench < 5", after: { benchSize: 2 } });
    expect(byKey(K7)).toMatchObject({ status: "NEEDS_REVIEW", aiGenerated: true }); // 5 judges, date from the file name: summary filled
  });
});
