import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({ auditEvent: vi.fn(), add: vi.fn(), extFind: vi.fn(), runFind: vi.fn(), runCount: vi.fn() }));
vi.mock("@/lib/audit/service", () => ({ auditEvent: m.auditEvent, queryAuditLog: vi.fn(), getAuditStats: vi.fn() }));
vi.mock("@/lib/etl/queue", () => ({ sourceSyncQueue: { add: m.add } }));
vi.mock("@/lib/db", () => ({ prisma: {
  externalId: { findMany: m.extFind }, tenure: { findMany: async () => [] }, sourceSnapshot: { findMany: async () => [] },
  updateRun: { findMany: m.runFind, count: m.runCount }, $transaction: (a: Promise<unknown>[]) => Promise.all(a),
} }));

import { testApp, sessionCookie } from "./helpers";
import { wikidataOffices } from "@/lib/updater/adapters/wikidata-offices";
import { COUNCILS } from "@/lib/updater/adapters/council-members";
import { DISTRICT_CONFIGS } from "@/lib/updater/adapters/district-officers";
import { STATE_OFFICES } from "@/lib/updater/adapters/state-offices";
import { STATE_CONFIGS } from "@/lib/updater/adapters/state-rosters";
import { COURT_CONFIGS } from "@/lib/updater/adapters/judges";

const URL = "/api/admin/imports";
const PM = readFileSync(join(__dirname, "../../lib/updater/adapters/__fixtures__/wikidata-offices/Q192711.json"));
let app: FastifyInstance, admin: string, moderator: string, dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "lt-imports-"));
  process.env.IMPORT_DIR = dir;
  app = await testApp();
  admin = await sessionCookie("ADMIN");
  moderator = await sessionCookie("MODERATOR");
});
afterAll(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); delete process.env.IMPORT_DIR; });
beforeEach(() => {
  vi.clearAllMocks(); vi.restoreAllMocks();
  m.add.mockResolvedValue({ id: "41" });
  m.extFind.mockImplementation(async ({ where }) => (where.entityType === "position" ? [{ value: "Q192711", entityId: "pos-pm" }] : []));
  for (const f of readdirSync(dir)) rmSync(join(dir, f));
});

interface Part { name?: string; data?: Buffer; fileName?: string; mime?: string }
/** A multipart body; the fields come after the file unless told otherwise, as a client may send either. */
function form(fields: Record<string, string>, file: Part | null = {}) {
  const b = "----lt88", out: Buffer[] = [];
  if (file) out.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${file.name ?? "file"}"; filename="${file.fileName ?? "Q192711.json"}"\r\nContent-Type: ${file.mime ?? "application/json"}\r\n\r\n`), file.data ?? PM, Buffer.from("\r\n"));
  for (const [k, v] of Object.entries(fields)) out.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  out.push(Buffer.from(`--${b}--\r\n`));
  return { payload: Buffer.concat(out), headers: { "content-type": `multipart/form-data; boundary=${b}` } };
}
const good = { adapter: "wikidata-offices", url: "https://www.wikidata.org/wiki/Q192711", key: "Q192711" };
const post = (f: ReturnType<typeof form>, headers: Record<string, string> = { cookie: admin, "x-loktantra-import": "1" }) =>
  app.inject({ method: "POST", url: URL, payload: f.payload, headers: { ...f.headers, ...headers } });

describe("guard", () => {
  it("needs ADMIN on every route", async () => {
    for (const [method, url] of [["GET", URL], ["GET", `${URL}/adapters`], ["POST", URL]] as const) {
      expect((await app.inject({ method, url })).statusCode).toBe(401);
      expect((await app.inject({ method, url, headers: { cookie: moderator } })).statusCode).toBe(403);
    }
    expect(m.auditEvent).not.toHaveBeenCalled();
  });

  it("refuses a POST without the custom header, or that is not multipart, and audits it", async () => {
    expect((await post(form(good), { cookie: admin })).statusCode).toBe(400);
    const json = await app.inject({ method: "POST", url: URL, headers: { cookie: admin, "x-loktantra-import": "1" }, payload: { a: 1 } });
    expect(json.statusCode).toBe(415);
    expect(m.auditEvent).toHaveBeenCalledTimes(2);
    expect(m.add).not.toHaveBeenCalled();
  });
});

describe("POST", () => {
  it("stores the file under a random name, queues one attempt, answers 202 and audits without the content", async () => {
    const res = await post(form(good));
    expect(res.statusCode, res.body).toBe(202);
    const body = res.json();
    expect(body).toEqual({ jobId: "41", adapter: "wikidata-offices", proposals: expect.any(Number), sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(body.proposals).toBeGreaterThan(0);

    const [stored] = readdirSync(dir);
    expect(stored).toMatch(/^[0-9a-f-]{36}\.json$/);
    expect(readFileSync(join(dir, stored)).equals(PM)).toBe(true);
    const meta = { fileName: "Q192711.json", size: PM.length, sha256: body.sha256, url: good.url, key: "Q192711" };
    expect(m.add).toHaveBeenCalledWith("import", {
      adapterId: "wikidata-offices", path: join(dir, stored), key: "Q192711", url: good.url, contentType: "application/json", ext: "json",
      importMeta: { ...meta, uploadedBy: "user-admin" },
    }, { attempts: 1 });
    expect(m.auditEvent).toHaveBeenCalledTimes(1);
    expect(m.auditEvent.mock.calls[0][0]).toMatchObject({ action: "updater.import", resource: "UpdateRun", userId: "user-admin", result: "success" });
    expect(m.auditEvent.mock.calls[0][0].payload).toEqual({ adapter: "wikidata-offices", ...meta });
  });

  it("413 over 20 MB, nothing stored", async () => {
    const res = await post(form(good, { data: Buffer.alloc(20 * 1024 * 1024 + 1, 0x20) }));
    expect(res.statusCode).toBe(413);
    expect(res.json()).toEqual({ error: "File too large", reason: "a file may have at most 20 MB" });
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({ result: "failure" }));
    // exactly 20 MB passes the size limit and fails as JSON
    expect((await post(form(good, { data: Buffer.alloc(20 * 1024 * 1024, 0x20) }))).json().reason).toMatch(/not json/);
    expect(readdirSync(dir)).toEqual([]);
  });

  it.each<[string, Record<string, string>, Part | null, RegExp]>([
    ["unknown adapter", { ...good, adapter: "nope" }, {}, /unknown adapter/],
    ["type not accepted", good, { fileName: "a.csv", mime: "text/csv" }, /imports json, not csv/],
    ["pdf that is JSON", good, { fileName: "a.pdf", mime: "application/pdf" }, /imports json, not pdf/],
    ["MIME mismatch", good, { mime: "text/html" }, /cannot be sent as text\/html/],
    ["json that is not JSON", good, { data: Buffer.from("a,b") }, /not json/],
    ["JSON the adapter cannot parse", good, { data: Buffer.from('{"secret":1}') }, /could not parse/],
    ["bad url", { ...good, url: "javascript:alert(1)" }, {}, /http\(s\)/],
    ["missing key", { adapter: good.adapter, url: good.url }, {}, /key is required/],
    ["key of an unmapped office (zero proposals)", { ...good, key: "Q1" }, {}, /nothing to import/],
    ["no file", good, null, /file part is required/],
    ["file under another name", good, { name: "upload" }, /must be named "file"/],
  ])("400 on %s: audited, not stored, not queued", async (name, fields, file, reason) => {
    if (name.startsWith("key of")) m.extFind.mockResolvedValue([]);
    const res = await post(form(fields, file));
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json()).toMatchObject({ error: expect.any(String), reason: expect.stringMatching(reason) });
    expect(m.auditEvent).toHaveBeenCalledTimes(1);
    expect(m.auditEvent.mock.calls[0][0]).toMatchObject({ result: "failure", reason: expect.stringMatching(reason) });
    expect(m.add).not.toHaveBeenCalled();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("a schema violation names the path, never the value", async () => {
    vi.spyOn(wikidataOffices, "parse").mockResolvedValue([{ entityType: "tenure", op: "close", matchKey: "k", after: { endDate: "2020-01-01", phone: "9876543210" }, sourceUrl: "u" }]);
    const res = await post(form(good));
    expect(res.statusCode).toBe(400);
    expect(res.json().reason).toMatch(/violates its schema/);
    expect(res.body + JSON.stringify(m.auditEvent.mock.calls)).not.toContain("9876543210");
  });

  it("deletes the stored file when the queue refuses the job: a plain 500, audited", async () => {
    m.add.mockRejectedValue(new Error("redis secret"));
    const res = await post(form(good));
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain("secret");
    expect(readdirSync(dir)).toEqual([]);
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({ result: "failure", reason: "Internal server error" }));
  });
});

describe("GET", () => {
  it("lists import runs, paginated", async () => {
    m.runFind.mockResolvedValue([{ id: "r1" }]); m.runCount.mockResolvedValue(1);
    const res = await app.inject({ method: "GET", url: `${URL}?limit=10&offset=5`, headers: { cookie: admin } });
    expect(res.json()).toEqual({ data: [{ id: "r1" }], total: 1, limit: 10, offset: 5 });
    expect(m.runFind).toHaveBeenCalledWith(expect.objectContaining({ where: { trigger: "import" }, take: 10, skip: 5 }));
    expect((await app.inject({ method: "GET", url: `${URL}?limit=101`, headers: { cookie: admin } })).statusCode).toBe(400);
  });

  it("lists the adapters that take imports", async () => {
    const res = await app.inject({ method: "GET", url: `${URL}/adapters`, headers: { cookie: admin } });
    expect(res.json()).toEqual({ data: [
      { id: "wikidata-offices", importTypes: ["json"], needsKey: true, keyHint: expect.stringContaining("QID") },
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
    ] });
  });
});
