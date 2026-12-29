import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { FastifyInstance } from "fastify";

const m = vi.hoisted(() => ({
  person: vi.fn(), hidden: vi.fn(async () => [] as unknown[]), findMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(),
  getCachedVariants: vi.fn(), setCachedVariants: vi.fn(), invalidateMediaCache: vi.fn(),
  add: vi.fn(), batchIngestPersonMedia: vi.fn(), batchIngestPartyMedia: vi.fn(), refreshStaleAssets: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ prisma: { suppression: { findMany: m.hidden }, person: { findUnique: m.person }, mediaAsset: { findMany: m.findMany, findFirst: m.findFirst, updateMany: m.updateMany } } }));
vi.mock("@/lib/media/cache", () => ({
  getCachedVariants: m.getCachedVariants, setCachedVariants: m.setCachedVariants, invalidateMediaCache: m.invalidateMediaCache,
}));
vi.mock("@/lib/etl/queue", () => ({ imageIngestQueue: { add: m.add } }));
vi.mock("@/lib/media/ingestion", () => ({
  batchIngestPersonMedia: m.batchIngestPersonMedia, batchIngestPartyMedia: m.batchIngestPartyMedia, refreshStaleAssets: m.refreshStaleAssets,
}));

import { sessionCookie, testApp } from "@/routes/__tests__/helpers";

let app: FastifyInstance;
let admin: string;
let user: string;
beforeAll(async () => {
  app = await testApp();
  admin = await sessionCookie("ADMIN");
  user = await sessionCookie("MODERATOR");
});
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

const variants = { thumb: "/t.webp", full: "/f.webp" };

describe("GET /api/media/entity/:type/:id", () => {
  it("returns cached variants", async () => {
    m.getCachedVariants.mockResolvedValue(variants);
    const res = await app.inject({ url: "/api/media/entity/person/p1" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ entityType: "person", entityId: "p1", variants, cached: true });
    expect(m.findFirst).not.toHaveBeenCalled();
  });

  it("reads the latest active asset and warms the cache", async () => {
    m.getCachedVariants.mockResolvedValue(null);
    const fetchedAt = new Date("2026-01-02T03:04:05.000Z");
    m.findFirst.mockResolvedValue({
      id: "a1", publicUrl: "https://cdn/x.png", variants, mediaType: "profile", sourceTrust: "OFFICIAL",
      isVerified: true, width: 400, height: 300, format: "webp", fetchedAt,
    });
    const res = await app.inject({ url: "/api/media/entity/party/bjp" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      entityType: "party", entityId: "bjp", hasMedia: true, mediaType: "profile", publicUrl: "https://cdn/x.png",
      variants, sourceTrust: "OFFICIAL", isVerified: true, dimensions: { width: 400, height: 300 }, format: "webp",
      fetchedAt: fetchedAt.toISOString(),
    });
    expect(m.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { entityType: "party", entityId: "bjp", isActive: true }, orderBy: { updatedAt: "desc" },
    }));
    expect(m.setCachedVariants).toHaveBeenCalledWith("party", "bjp", variants);
  });

  it("404 with hasMedia false when there is no asset", async () => {
    m.getCachedVariants.mockResolvedValue(null);
    m.findFirst.mockResolvedValue(null);
    const res = await app.inject({ url: "/api/media/entity/court/sc" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ entityType: "court", entityId: "sc", variants: null, hasMedia: false });
  });

  it("400 for an unknown entity type", async () => {
    const res = await app.inject({ url: "/api/media/entity/alien/x" });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Invalid entity type: alien" });
  });
});

describe("DELETE /api/media/entity/:type/:id (ADMIN)", () => {
  const del = (url: string, cookie?: string) => app.inject({ method: "DELETE", url, headers: cookie ? { cookie } : {} });

  it("soft-deletes and invalidates the cache", async () => {
    const res = await del("/api/media/entity/person/p1", admin);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ success: true, entityType: "person", entityId: "p1" });
    expect(m.updateMany).toHaveBeenCalledWith({ where: { entityType: "person", entityId: "p1" }, data: { isActive: false } });
    expect(m.invalidateMediaCache).toHaveBeenCalledWith("person", "p1");
  });

  it("400 for an unknown entity type", async () => {
    const res = await del("/api/media/entity/alien/x", admin);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Invalid entity type" });
  });

  it("401 without a session, 403 below ADMIN", async () => {
    expect((await del("/api/media/entity/person/p1")).statusCode).toBe(401);
    const res = await del("/api/media/entity/person/p1", user);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "Admin access required." });
    expect(m.updateMany).not.toHaveBeenCalled();
  });
});

describe("POST /api/media/ingest (ADMIN)", () => {
  const ingest = (payload: unknown, cookie: string | null = admin) => app.inject({
    method: "POST", url: "/api/media/ingest",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    payload: typeof payload === "string" ? payload : JSON.stringify(payload),
  });

  it("queues a single entity with the dedupe job id", async () => {
    const res = await ingest({ entityType: "person", entityId: "p1", entityName: "A B" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ queued: true, entityType: "person", entityId: "p1", mediaType: "profile" });
    expect(m.add).toHaveBeenCalledWith("ingest-entity",
      { entityType: "person", entityId: "p1", entityName: "A B", mediaType: "profile" },
      { jobId: "person:p1:profile" });
  });

  it("runs the batch modes", async () => {
    m.batchIngestPersonMedia.mockResolvedValue({ queued: 4 });
    expect((await ingest({ batch: "persons", ids: ["a"] })).json()).toEqual({ queued: 4, batch: "persons" });
    expect(m.batchIngestPersonMedia).toHaveBeenCalledWith(["a"]);
    m.batchIngestPartyMedia.mockResolvedValue({ queued: 2 });
    expect((await ingest({ batch: "parties" })).json()).toEqual({ queued: 2, batch: "parties" });
    m.refreshStaleAssets.mockResolvedValue({ refreshed: 7 });
    expect((await ingest({ batch: "refresh" })).json()).toEqual({ refreshed: 7 });
    expect(m.refreshStaleAssets).toHaveBeenCalledWith(30);
  });

  it("400 Invalid JSON body / Validation failed", async () => {
    const bad = await ingest("{nope");
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: "Invalid JSON body" });
    const invalid = await ingest({ entityType: "alien", entityId: "x" });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({ error: "Validation failed", issues: expect.any(Array) });
    expect(m.add).not.toHaveBeenCalled();
  });

  it("401 without a session, 403 below ADMIN", async () => {
    expect((await ingest({ batch: "persons" }, null)).statusCode).toBe(401);
    expect((await ingest({ batch: "persons" }, user)).statusCode).toBe(403);
    expect(m.batchIngestPersonMedia).not.toHaveBeenCalled();
  });
});

describe("GET /api/media/photo/:name", () => {
  const dir = mkdtempSync(join(tmpdir(), "media-")), name = "p1-128-0123abcd.webp";
  const photoUrl = "https://commons.wikimedia.org/wiki/Special:FilePath/A.jpg?width=400";
  const asset = { entityId: "p1", sourceUrl: "https://commons.wikimedia.org/wiki/File:A.jpg", variants: { avatar: `/api/media/photo/${name}`, card: "/api/media/photo/p1-400-0123abcd.webp", licence: "CC0", author: "A" } };
  beforeAll(() => { process.env.MEDIA_DIR = dir; mkdirSync(join(dir, "person-photos")); writeFileSync(join(dir, "person-photos", name), "webp"); writeFileSync(join(dir, "secret.webp"), "no"); });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  beforeEach(() => { m.hidden.mockResolvedValue([]); m.person.mockResolvedValue({ id: "p1", photoUrl }); m.findMany.mockResolvedValue([asset]); });
  const get = (n: string) => app.inject({ url: `/api/media/photo/${n}` });

  it("serves the stored picture; a hidden one leaves the CDN in minutes", async () => {
    const res = await get(name);
    expect([res.statusCode, res.headers["content-type"], res.body]).toEqual([200, "image/webp", "webp"]);
    expect(res.headers["cache-control"]).toBe("public, max-age=86400, s-maxage=300");
  });

  it("is gone when an admin hides the photo or the person has another one", async () => {
    m.hidden.mockResolvedValue([{ entityType: "Person", entityId: "p1", field: "photoUrl" }]);
    expect((await get(name)).statusCode).toBe(404);
    m.hidden.mockResolvedValue([]);
    m.person.mockResolvedValue({ id: "p1", photoUrl: photoUrl.replace("A.jpg", "B.jpg") });
    expect((await get(name)).statusCode).toBe(404);
  });

  it("knows only the names it gave out", async () => {
    for (const n of ["p1-128-ffffffff.webp", "p1-64-0123abcd.webp", "..%2Fsecret.webp", "secret.webp", "p1-128-0123abcd.png"]) expect((await get(n)).statusCode, n).toBe(404);
  });
});
