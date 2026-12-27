import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";

const m = vi.hoisted(() => {
  const tx = { suppression: { create: vi.fn(), deleteMany: vi.fn() }, entityEvent: { create: vi.fn() } };
  return {
    tx, drop: vi.fn(), revalidate: vi.fn(),
    prisma: {
      $transaction: vi.fn(async (arg: unknown) => (typeof arg === "function" ? (arg as (t: typeof tx) => unknown)(tx) : Promise.all(arg as unknown[]))),
      suppression: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
      person: { findUnique: vi.fn() },
      tenure: { findUnique: vi.fn() },
    },
  };
});
vi.mock("@/lib/db", () => ({ prisma: m.prisma }));
vi.mock("@/lib/frontend-revalidate", () => ({ revalidateFrontend: m.revalidate }));
vi.mock("@/lib/search/drop", () => ({ dropSearchDocs: m.drop }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import {
  createSuppression, deleteSuppression, listSuppressions, parseFactRef, SuppressionConflict, SuppressionInvalid, SuppressionNotFound,
} from "../suppression-admin";

const row = (over = {}) => ({ id: "s1", entityType: "Person", entityId: "c1", field: "photoUrl", reason: "notice", noticeRef: null, createdBy: "u1", createdAt: new Date(0), ...over });

beforeEach(() => {
  vi.clearAllMocks();
  m.drop.mockResolvedValue(0);
  m.tx.suppression.create.mockImplementation(async ({ data }: { data: object }) => row(data));
  m.prisma.person.findUnique.mockResolvedValue({ id: "c1" });
});

describe("parseFactRef", () => {
  it.each([
    ["Person.photoUrl#c1", { entityType: "Person", field: "photoUrl", entityId: "c1" }],
    ["Tenure.*#t1", { entityType: "Tenure", field: "*", entityId: "t1" }],
    ["  Tenure.mechanism#clx_9-a  ", { entityType: "Tenure", field: "mechanism", entityId: "clx_9-a" }],
    ["Person.name#pos-pm.1:x", { entityType: "Person", field: "*", entityId: "pos-pm.1:x" }], // whole-row fields are stored as "*"
    ["Tenure.positionId#t1", { entityType: "Tenure", field: "*", entityId: "t1" }],
  ])("accepts %s", (ref, want) => expect(parseFactRef(ref)).toEqual(want));

  it.each([
    ["Constitution.*#x", /not a Fact entity/], // editorial
    ["Suppression.*#x", /not a Fact entity/],
    ["Person.nope#c1", /no field nope/],
    ["Tenure.person#t1", /relation: hide Person itself, or Tenure\.personId/],
    ["Person.photoUrl", /Entity\.field#id/],
    ["Person.photoUrl#", /Entity\.field#id/],
    ["Person.photo-Url#c1", /Entity\.field#id/],
    ["Person.photoUrl#a b", /Entity\.field#id/],
    ["Person.photoUrl#a#b", /Entity\.field#id/],
    ["Person.photoUrl#a\"b", /Entity\.field#id/],
    [`Person.photoUrl#${"x".repeat(65)}`, /Entity\.field#id/],
  ])("refuses %s", (ref, msg) => expect(() => parseFactRef(ref)).toThrow(msg));

  it("throws the typed error", () => expect(() => parseFactRef("x")).toThrow(SuppressionInvalid));
});

describe("createSuppression", () => {
  it("writes the Suppression and its EntityEvent in one transaction, then drops the search doc", async () => {
    const r = await createSuppression({ ref: "Person.photoUrl#c1", reason: "notice", noticeRef: "LN-1", userId: "u1" });
    expect(m.tx.suppression.create).toHaveBeenCalledWith({ data: { entityType: "Person", entityId: "c1", field: "photoUrl", reason: "notice", noticeRef: "LN-1", createdBy: "u1" } });
    expect(m.tx.entityEvent.create).toHaveBeenCalledWith({ data: {
      entityType: "Person", entityId: "c1", eventType: "suppression.created", source: "admin",
      payload: { ref: "Person.photoUrl#c1", field: "photoUrl", reason: "notice", noticeRef: "LN-1", suppressionId: "s1" },
    } });
    expect(m.drop).toHaveBeenCalledWith("Person", "c1");
    expect(r).toMatchObject({ id: "s1", ref: "Person.photoUrl#c1", entityFound: true });
  });

  it("accepts an id with no row yet (entityFound false)", async () => {
    m.prisma.tenure.findUnique.mockResolvedValue(null);
    expect(await createSuppression({ ref: "Tenure.*#t9", reason: "r", userId: "u1" })).toMatchObject({ entityFound: false, noticeRef: null });
  });

  it("maps a unique violation to SuppressionConflict and drops nothing", async () => {
    m.tx.suppression.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "5" }));
    await expect(createSuppression({ ref: "Person.*#c1", reason: "r", userId: "u1" })).rejects.toThrow(SuppressionConflict);
    expect(m.drop).not.toHaveBeenCalled();
  });

  it("a failed row lookup is unknown (null), not 'no such row'", async () => {
    m.prisma.person.findUnique.mockRejectedValue(new Error("db"));
    expect(await createSuppression({ ref: "Person.*#c1", reason: "r", userId: "u1" })).toMatchObject({ entityFound: null });
  });

  it("a failing search drop does not fail the hide", async () => {
    m.drop.mockRejectedValue(new Error("es down"));
    await expect(createSuppression({ ref: "Person.*#c1", reason: "r", userId: "u1" })).resolves.toMatchObject({ id: "s1" });
  });

  it("validates before writing", async () => {
    await expect(createSuppression({ ref: "Person.nope#c1", reason: "r", userId: "u1" })).rejects.toThrow(SuppressionInvalid);
    expect(m.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("deleteSuppression", () => {
  it("deletes and writes the EntityEvent in one transaction", async () => {
    m.prisma.suppression.findUnique.mockResolvedValue(row());
    m.tx.suppression.deleteMany.mockResolvedValue({ count: 1 });
    expect(await deleteSuppression("s1", "u2")).toMatchObject({ id: "s1", ref: "Person.photoUrl#c1" });
    expect(m.tx.entityEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ entityType: "Person", entityId: "c1", eventType: "suppression.deleted", source: "admin" }) });
  });

  it("404 when missing, or deleted meanwhile", async () => {
    m.prisma.suppression.findUnique.mockResolvedValue(null);
    await expect(deleteSuppression("nope", "u2")).rejects.toThrow(SuppressionNotFound);
    m.prisma.suppression.findUnique.mockResolvedValue(row());
    m.tx.suppression.deleteMany.mockResolvedValue({ count: 0 });
    await expect(deleteSuppression("s1", "u2")).rejects.toThrow(SuppressionNotFound);
    expect(m.tx.entityEvent.create).not.toHaveBeenCalled();
  });
});

describe("listSuppressions", () => {
  it("pages newest first, with the reference", async () => {
    m.prisma.suppression.findMany.mockResolvedValue([row()]);
    m.prisma.suppression.count.mockResolvedValue(1);
    expect(await listSuppressions({ entityType: "Person", limit: 10, offset: 0 })).toMatchObject({ data: [{ ref: "Person.photoUrl#c1" }], total: 1, limit: 10, offset: 0 });
    expect(m.prisma.suppression.findMany).toHaveBeenCalledWith({ where: { entityType: "Person" }, orderBy: { createdAt: "desc" }, take: 10, skip: 0 });
  });
});

describe("frontend revalidation (Story 13.10)", () => {
  it("a hide and an unhide call it, without waiting for it", async () => {
    m.revalidate.mockReturnValue(new Promise(() => {})); // never settles
    await createSuppression({ ref: "Person.photoUrl#c1", reason: "notice", userId: "u1" });
    m.prisma.suppression.findUnique.mockResolvedValue(row());
    m.tx.suppression.deleteMany.mockResolvedValue({ count: 1 });
    await deleteSuppression("s1", "u1");
    expect(m.revalidate).toHaveBeenCalledTimes(2);
  });

  it("a refused hide does not", async () => {
    await expect(createSuppression({ ref: "nope", reason: "x", userId: "u1" })).rejects.toThrow(SuppressionInvalid);
    m.prisma.suppression.findUnique.mockResolvedValue(null);
    await expect(deleteSuppression("missing", "u1")).rejects.toThrow(SuppressionNotFound);
    expect(m.revalidate).not.toHaveBeenCalled();
  });
});
