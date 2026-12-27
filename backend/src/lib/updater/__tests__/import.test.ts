import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { z } from "zod";

const snapFind = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ prisma: { sourceSnapshot: { findMany: snapFind } } }));

import { buildDoc, checkUpload, importAdapters, ImportInvalid, sweepUploads, uploadPath, type Upload } from "../import";
import { hashDoc } from "../fetch";
import { proposalSchema } from "../contract";
import { testAdapter } from "./test-adapter";
import type { Proposal, SourceAdapter } from "../types";
import { COUNCILS } from "../adapters/council-members";
import { DISTRICT_CONFIGS } from "../adapters/district-officers";
import { STATE_OFFICES } from "../adapters/state-offices";
import { STATE_CONFIGS } from "../adapters/state-rosters";
import { COURT_CONFIGS } from "../adapters/judges";

const prop = (after: Record<string, unknown> = { name: "A" }): Proposal => ({ entityType: "person", op: "update", matchKey: "k", after, sourceUrl: "https://example.org" });
const adapter = (o: Partial<SourceAdapter> = {}): SourceAdapter => ({
  ...testAdapter([]), id: "alpha", importTypes: ["csv", "json", "html", "pdf", "xlsx"],
  schema: proposalSchema("person", "update", z.object({ name: z.string() }).strict()), parse: async () => [prop()], ...o,
});
const up = (o: Partial<Upload> = {}): Upload => ({
  adapter: "alpha", file: Buffer.from("a,b\n1,2"), fileName: "roster.csv", declaredMime: "text/csv", url: "https://example.org/x", ...o,
});
const reason = (u: Upload, a = adapter()) => checkUpload(u, [a]).then(() => "accepted", (e) => { if (!(e instanceof ImportInvalid)) throw e; return e.message; });

beforeEach(() => { snapFind.mockReset().mockResolvedValue([]); });

describe("checkUpload", () => {
  it("accepts each type when extension, MIME and content agree", async () => {
    const xlsx = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    for (const [fileName, declaredMime, body] of [
      ["a.csv", "text/csv; charset=utf-8", "x,y"], ["a.JSON", "application/json", "[]"], ["a.html", "text/html", "<p>x"],
      ["a.pdf", "application/pdf", "%PDF-1.7 x"], ["a.xlsx", xlsx, "PK\x03\x04rest"],
    ]) expect(await reason(up({ fileName, declaredMime, file: Buffer.from(body, "latin1") })), fileName).toBe("accepted");
  });

  it("returns the document, the count and the hash; the key defaults to the file name", async () => {
    const r = await checkUpload(up(), [adapter()]);
    expect(r).toMatchObject({ adapter: "alpha", type: "csv", proposals: 1, size: 7, doc: { key: "roster", url: "https://example.org/x", body: "a,b\n1,2", contentType: "text/csv" } });
    expect(r.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect((await checkUpload(up({ key: "2026/rs:1" }), [adapter()])).doc.key).toBe("2026/rs:1");
  });

  it.each<[string, Partial<Upload>, RegExp]>([
    ["unknown adapter", { adapter: "nope" }, /unknown adapter/],
    ["unknown extension", { fileName: "a.exe" }, /must end in/],
    ["no extension", { fileName: "csv" }, /must end in/],
    ["MIME of another type", { declaredMime: "application/pdf" }, /cannot be sent as application\/pdf/],
    ["JSON named pdf", { fileName: "a.pdf", declaredMime: "application/pdf", file: Buffer.from("{}") }, /not pdf/],
    ["text named json", { fileName: "a.json", declaredMime: "application/json" }, /not json/],
    ["text named xlsx", { fileName: "a.xlsx", declaredMime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }, /not xlsx/],
    ["invalid UTF-8", { file: Buffer.from([0x61, 0xff, 0xfe]) }, /UTF-8/],
    ["NUL byte", { file: Buffer.from("a\0b") }, /not csv/],
    ["ftp url", { url: "ftp://example.org/x" }, /http\(s\)/],
    ["url with credentials", { url: "https://user:secret@example.org/x" }, /http\(s\)/],
    ["bad url", { url: "example" }, /http\(s\)/],
    ["long url", { url: `https://example.org/${"x".repeat(500)}` }, /500/],
    ["bad key", { key: "a b" }, /key must be/],
    ["file name unusable as a key", { fileName: "my file.csv" }, /key must be/],
  ])("refuses %s", async (_n, o, expected) => { expect(await reason(up(o))).toMatch(expected); });

  it("refuses a type the adapter does not take, an adapter without imports, and a missing required key", async () => {
    expect(await reason(up(), adapter({ importTypes: ["json"] }))).toBe("alpha imports json, not csv");
    expect(await reason(up(), adapter({ importTypes: undefined }))).toMatch(/does not take imports/);
    expect(await reason(up(), adapter({ importKey: "the year" }))).toBe("key is required: the year");
  });

  it("refuses what the adapter cannot use, without quoting the file", async () => {
    expect(await reason(up(), adapter({ parse: async () => { throw new Error("bad row: SECRET 98765"); } }))).toBe("alpha could not parse this file");
    const schema = await reason(up(), adapter({ parse: async () => [prop({ name: "A", phone: "9876543210" })] }));
    expect(schema).toMatch(/violates its schema at after/);
    expect(schema).not.toContain("9876543210");
    expect(await reason(up(), adapter({ parse: async () => [] }))).toMatch(/nothing to import/);
  });

  it("refuses a file already processed for its key, and takes it again once the hash is cleared", async () => {
    const { doc } = await checkUpload(up(), [adapter()]);
    snapFind.mockResolvedValue([{ key: "roster", contentHash: hashDoc(doc), itemCount: 1 }]);
    expect(await reason(up())).toMatch(/already processed/);
    snapFind.mockResolvedValue([{ key: "roster", contentHash: "", itemCount: 1 }]);
    expect(await reason(up())).toBe("accepted");
  });

  it("does not blame the file for a database error", async () => {
    const down = Object.assign(new Error("db down"), { name: "PrismaClientInitializationError" });
    await expect(checkUpload(up(), [adapter({ parse: async () => { throw down; } })])).rejects.toBe(down);
  });
});

describe("buildDoc", () => {
  it("keeps binary files as bytes with an empty body, and drops a text BOM", () => {
    const d = { key: "k", url: "u", contentType: "c" };
    const pdf = Buffer.from("%PDF-1.4");
    expect(buildDoc("pdf", pdf, d)).toEqual({ ...d, body: "", bytes: pdf });
    expect(buildDoc("json", Buffer.from("\ufeff[1]"), d)).toEqual({ ...d, body: "[1]" });
  });
});

describe("stored files", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "lt-sweep-")); process.env.IMPORT_DIR = dir; });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); delete process.env.IMPORT_DIR; });

  it("resolves any job path inside IMPORT_DIR", () => {
    for (const p of ["/etc/u.csv", "../../u.csv", join(dir, "u.csv")]) expect(uploadPath(p)).toBe(join(dir, "u.csv"));
  });

  it("sweeps only files older than 7 days, and a missing folder is nothing to sweep", async () => {
    const now = Date.now(), day = 86_400;
    for (const [name, days] of [["old.csv", 8], ["new.csv", 6]] as const) {
      writeFileSync(join(dir, name), "x");
      utimesSync(join(dir, name), now / 1000 - days * day, now / 1000 - days * day);
    }
    expect(await sweepUploads(now)).toBe(1);
    expect(readdirSync(dir)).toEqual(["new.csv"]);
    process.env.IMPORT_DIR = join(dir, "none");
    expect(await sweepUploads(now)).toBe(0);
  });
});

describe("importAdapters", () => {
  it("lists only adapters that take imports", () => {
    expect(importAdapters([adapter({ importKey: "the year", importTypes: ["csv"] }), adapter({ id: "beta", importTypes: undefined })]))
      .toEqual([{ id: "alpha", importTypes: ["csv"], needsKey: true, keyHint: "the year" }]);
    expect(importAdapters()).toEqual([
      expect.objectContaining({ id: "wikidata-offices", importTypes: ["json"], needsKey: true }),
      { id: "activity", importTypes: ["csv"], needsKey: false, keyHint: null },
      { id: "hand-entry", importTypes: ["json"], needsKey: false, keyHint: null },
      { id: "sci-judgments", importTypes: ["html"], needsKey: true, keyHint: expect.stringContaining("date range") },
      { id: "union-ministers", importTypes: ["html"], needsKey: false, keyHint: null },
      ...STATE_CONFIGS.map((c) => ({ id: `state-rosters-${c.state.toLowerCase()}`, importTypes: "manual" in c ? ["json"] : ["html"], needsKey: false, keyHint: null })),
      ...COURT_CONFIGS.map((c) => ({ id: `judges-${c.court}`, importTypes: "manual" in c ? ["json"] : ["html"], needsKey: false, keyHint: null })),
      { id: "eci-results", importTypes: ["html", "json"], needsKey: true, keyHint: expect.stringContaining("the Election") },
      { id: "affidavits", importTypes: ["json"], needsKey: true, keyHint: expect.stringContaining("the Election") },
      { id: "eci-stats", importTypes: ["xlsx", "pdf"], needsKey: true, keyHint: expect.stringContaining("Lok Sabha") },
      { id: "lgd", importTypes: ["csv"], needsKey: false, keyHint: null },
      { id: "district-constituencies", importTypes: ["csv"], needsKey: false, keyHint: null },
      ...STATE_OFFICES.map((c) => ({ id: `state-offices-${c.state.toLowerCase()}`, importTypes: ["json"], needsKey: false, keyHint: null })),
      ...COUNCILS.map((c) => ({ id: `council-members-${c.state.toLowerCase()}`, importTypes: ["json"], needsKey: false, keyHint: null })),
      ...DISTRICT_CONFIGS.map((c) => ({ id: `district-officers-${c.state.toLowerCase()}`, importTypes: ["json"], needsKey: false, keyHint: null })),
    ]);
  });
});
