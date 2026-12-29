import { mkdtempSync, readFileSync, readdirSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakePrisma } from "@/lib/updater/__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("@/lib/updater/__tests__/fake-prisma").fakePrisma> }));
const http = vi.hoisted(() => ({ get: vi.fn(), sleep: vi.fn(async () => undefined) }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/updater/fetch", () => ({ httpGet: http.get, clock: { sleep: http.sleep } }));

import { photosOf } from "@/lib/data/photo";
import { licenceOk, readFilePage, storePersonPhoto, storePhotos } from "../person-photos";

const dir = mkdtempSync(join(tmpdir(), "photos-"));
process.env.MEDIA_DIR = dir;
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const page = (f: string) => readFileSync(join(__dirname, "../__fixtures__", `${f}.html`), "utf8");
let jpeg: Buffer;
beforeAll(async () => { jpeg = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#a86" } }).jpeg().toBuffer(); });
const url = (f: string) => `https://commons.wikimedia.org/wiki/Special:FilePath/${f}?width=400`;
const seed = (people: Record<string, unknown>[], suppression: unknown[] = []) => { fake.current = fakePrisma({ person: people, mediaAsset: [], suppression } as never); };
const assets = () => fake.current.rows("mediaAsset");
const answer = (f: string) => http.get.mockImplementation(async (u: string) => (u.includes("/wiki/File:") ? { body: page(f) } : { bytes: new Uint8Array(jpeg) }));
const files = () => readdirSync(join(dir, "person-photos")).sort();

beforeEach(() => { http.get.mockReset(); rmSync(dir, { recursive: true, force: true }); });

describe("readFilePage", () => {
  it("reads licence, author, source and the picture from a real file page", () => {
    const p = readFilePage(page("cc-by"));
    expect(p).toMatchObject({ licence: "CC BY 4.0" });
    expect(p.author).toContain("Himanshu Arya Khowal");
    expect(p.image).toMatch(/^https:\/\/(upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/[^?]+$/);
    expect(readFilePage(page("parliament"))).toMatchObject({ author: "Sansad", source: "https://sansad.in/ls/members" });
    expect(readFilePage(page("unknown-author")).author).toBeNull();
  });
  it("reads the name out of a creator box, not its style sheet or its links", () => {
    expect(readFilePage(page("creator")).author).toBe("Sangram Keshari Senapati");
    expect(readFilePage(page("secretariat")).author).toBe("Vice President's Secretariat");
    const row = (a: string) => page("lssapi").replace(/(fileinfotpl(?:_|&#95;)aut"[\s\S]*?<td[^>]*>)[\s\S]*?<\/td>/, `$1${a}</td>`);
    expect(readFilePage(row("<a>Institution:President's Office</a>")).author).toBe("President's Office");
    expect(readFilePage(row("<style>.a{color:red}</style>")).author).toBeNull();
  });
});

describe("licenceOk", () => {
  it("accepts open licences only", () => {
    for (const l of ["CC0", "Public domain", "CC BY 3.0", "CC BY-SA 4.0", "CC BY-SA 3.0 in", "GODL-India"]) expect(licenceOk(l), l).toBe(true);
    for (const l of ["Fair use", "", "CC BY-NC 4.0", "CC BY-ND 2.0", "CC BY-NC-SA 4.0", "GFDL"]) expect(licenceOk(l), l).toBe(false);
  });
});

describe("storePersonPhoto", () => {
  it("stores two sizes with author, licence and file page, once", async () => {
    seed([{ id: "p1", photoUrl: url("A%20B.jpg") }]);
    answer("cc-by");
    expect(await storePersonPhoto("p1")).toBe("stored");
    expect(files()).toEqual([expect.stringMatching(/^p1-128-[0-9a-f]{8}\.webp$/), expect.stringMatching(/^p1-400-[0-9a-f]{8}\.webp$/)]);
    expect(assets()).toEqual([expect.objectContaining({ entityType: "person", entityId: "p1", mediaType: "profile", isActive: true, sourceUrl: "https://commons.wikimedia.org/wiki/File:A%20B.jpg" })]);
    const photo = (await photosOf([{ id: "p1", photoUrl: url("A%20B.jpg") }])).get("p1")!;
    expect(photo).toMatchObject({ licence: "CC BY 4.0", page: "https://commons.wikimedia.org/wiki/File:A%20B.jpg", small: `/api/media/photo/${files()[0]}`, large: `/api/media/photo/${files()[1]}` });
    expect(await storePersonPhoto("p1")).toBe("skipped");
    expect(http.get).toHaveBeenCalledTimes(2);
  });

  it("asks for file names with underscores, so Commons does not redirect", async () => {
    seed([{ id: "p1", photoUrl: url("A%20B.jpg") }]);
    answer("cc-by");
    await storePersonPhoto("p1");
    expect(http.get.mock.calls[0][0]).toBe("https://commons.wikimedia.org/wiki/File:A_B.jpg");
  });

  it.each(["parliament", "lssapi", "unknown-author"])("refuses a file: %s; it is not asked for again", async (f) => {
    seed([{ id: "p1", photoUrl: url("A.jpg") }]);
    answer(f);
    expect(await storePersonPhoto("p1")).toBe("refused");
    expect((await photosOf([{ id: "p1", photoUrl: url("A.jpg") }])).size).toBe(0);
    expect(await storePersonPhoto("p1")).toBe("skipped");
    expect(http.get).toHaveBeenCalledTimes(1);
  });

  it("refuses a photo the national portal shows on its Parliament pages", async () => {
    seed([{ id: "p1", photoUrl: url("A.jpg") }]);
    http.get.mockResolvedValue({ body: page("lssapi").replaceAll("https://lssapi.nic.in/MemberProfile/biodata_1_12/1762.gif", "https://www.india.gov.in/my-government/indian-parliament/a") });
    expect(await storePersonPhoto("p1")).toBe("refused");
    expect(assets()[0].variants).toEqual({ refused: "Parliament's photo" });
  });

  it("refuses Parliament's photo by its file name too, but not a photo about an election", async () => {
    seed([{ id: "p1", photoUrl: url("Asha%20Lok%20Sabha%20photo.jpg") }, { id: "p2", photoUrl: url("Schedule%20for%20the%20Lok%20Sabha%20polls.jpg") }]);
    answer("cc-by");
    expect(await storePersonPhoto("p1")).toBe("refused");
    expect(await storePersonPhoto("p2")).toBe("stored");
  });

  it("leaves out a picture that does not show clearly who it is", async () => {
    seed([{ id: "p1", photoUrl: url("Himalayan%20University%20-%20Prize%20Distribution%20by%20Chief%20Guest%2C%20Shri%20Tapir%20Gao%20Ji.jpg") }]);
    answer("cc-by");
    expect(await storePersonPhoto("p1")).toBe("refused");
    expect(assets()[0].variants).toEqual({ refused: "the person is not clearly shown" });
  });

  it("replaces the photo when the file changes, and shows neither meanwhile", async () => {
    seed([{ id: "p1", photoUrl: url("A.jpg") }]);
    answer("cc-by");
    await storePersonPhoto("p1");
    expect((await photosOf([{ id: "p1", photoUrl: url("B.jpg") }])).size).toBe(0);
    fake.current.rows("person")[0].photoUrl = url("B.jpg");
    expect(await storePersonPhoto("p1")).toBe("stored");
    expect(assets()).toHaveLength(1);
  });

  it("does not store a photo an admin has hidden, nor a file that is not a picture", async () => {
    seed([{ id: "p1", photoUrl: url("A.jpg") }, { id: "p2", photoUrl: url("A.jpg") }], [{ id: "s", entityType: "Person", entityId: "p1", field: "photoUrl" }]);
    http.get.mockImplementation(async (u: string) => (u.includes("/wiki/File:") ? { body: page("cc-by") } : { bytes: new Uint8Array([1, 2, 3]) }));
    expect(await storePersonPhoto("p1")).toBe("skipped");
    expect(http.get).not.toHaveBeenCalled();
    expect(await storePersonPhoto("p2")).toBe("refused");
  });
});

describe("storePhotos", () => {
  const refuse = () => Promise.reject(Object.assign(new Error("429"), { httpStatus: 429, retryAfterSec: 7 }));
  it("waits as asked after a 429, then goes on", async () => {
    seed([{ id: "p1", photoUrl: url("A.jpg") }]);
    answer("cc-by");
    http.get.mockImplementationOnce(refuse);
    expect(await storePhotos()).toEqual({ stored: 1, refused: 0, skipped: 0, failed: 0 });
    expect(http.sleep).toHaveBeenCalledWith(7000);
  });
  it("stops for the day after three refusals in a row", async () => {
    seed(["a", "b", "c", "d", "e"].map((id) => ({ id, photoUrl: url(`${id}.jpg`) })));
    http.get.mockImplementation(refuse);
    await storePhotos();
    expect(http.get).toHaveBeenCalledTimes(3);
  });
  it("stops at once when asked to wait longer than two minutes, and after five failures in a row", async () => {
    seed(["a", "b", "c", "d", "e", "f", "g"].map((id) => ({ id, photoUrl: url(`${id}.jpg`) })));
    http.get.mockImplementation(() => Promise.reject(Object.assign(new Error("429"), { httpStatus: 429, retryAfterSec: 3600 })));
    http.sleep.mockClear();
    await storePhotos();
    expect(http.get).toHaveBeenCalledTimes(1);
    expect(http.sleep).not.toHaveBeenCalled();
    http.get.mockReset().mockRejectedValue(Object.assign(new Error("503"), { httpStatus: 503 }));
    expect(await storePhotos()).toMatchObject({ failed: 5 });
    expect(http.get).toHaveBeenCalledTimes(5);
  });
});
