import { describe, it, expect, vi, beforeEach } from "vitest";

const prisma = vi.hoisted(() => ({ answerCard: { create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() }, entityEvent: { findFirst: vi.fn() } }));
vi.mock("@/lib/db", () => ({ prisma }));

import { Prisma } from "@prisma/client";
import { saveCard, findByKey, findBySlug, isStale } from "../store";
import type { AnswerCard } from "@/types/answer-card";

beforeEach(() => { vi.clearAllMocks(); prisma.answerCard.updateMany.mockResolvedValue({ count: 0 }); });

describe("answer store", () => {
  it("saveCard creates the row", async () => {
    const c = { question: "q", slug: "s", provenance: { asOf: "2026-12-15" } } as unknown as AnswerCard;
    prisma.answerCard.create.mockResolvedValue({ card: c });
    expect(await saveCard("k", c)).toBe(c);
  });
  it("saveCard returns the stored card when a concurrent save won (P2002)", async () => {
    const stored = { question: "q" } as unknown as AnswerCard;
    prisma.answerCard.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" }));
    prisma.answerCard.findUnique.mockResolvedValue({ card: stored });
    const mine = { question: "q", slug: "s", provenance: { asOf: "d" } } as unknown as AnswerCard;
    expect(await saveCard("k", mine)).toBe(stored);
    expect(prisma.answerCard.findUnique).toHaveBeenCalledWith({ where: { key: "k" } });
  });
  it("saveCard rethrows P2002 on slug and other errors", async () => {
    const mine = { question: "q", slug: "s", provenance: { asOf: "d" } } as unknown as AnswerCard;
    const dup = new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" });
    prisma.answerCard.create.mockRejectedValue(dup);
    prisma.answerCard.findUnique.mockResolvedValue(null);
    await expect(saveCard("k", mine)).rejects.toBe(dup);
    prisma.answerCard.create.mockRejectedValue(new Error("db"));
    await expect(saveCard("k", mine)).rejects.toThrow("db");
  });
  it("findBySlug returns null for unknown", async () => {
    prisma.answerCard.findUnique.mockResolvedValue(null);
    expect(await findBySlug("nope")).toBeNull();
  });
  it("a card from before 12.7 is a cache miss and is replaced on save", async () => {
    prisma.answerCard.findUnique.mockResolvedValue({ card: { shortAnswer: "old" }, builtAt: null });
    expect(await findByKey("k")).toBeNull();
    prisma.answerCard.updateMany.mockResolvedValue({ count: 1 });
    const mine = { question: "q", slug: "s", provenance: { asOf: "d" } } as unknown as AnswerCard;
    expect(await saveCard("k", mine)).toBe(mine);
    expect(prisma.answerCard.updateMany).toHaveBeenCalledWith({ where: { key: "k", builtAt: null }, data: { card: mine, builtAt: expect.any(Date) } });
    expect(prisma.answerCard.create).not.toHaveBeenCalled();
  });
});

describe("isStale", () => {
  const now = new Date("2026-12-26T12:00:00Z"), builtAt = new Date("2026-12-26T11:00:00Z");
  it("before 12.7: always; RAG card: never; older than a day: always", async () => {
    expect(await isStale({ entityRefs: [], builtAt: null }, now)).toBe(true);
    expect(await isStale({ entityRefs: [], builtAt: new Date(0) }, now)).toBe(false);
    expect(await isStale({ entityRefs: ["p"], builtAt: new Date("2026-12-25T11:59:00Z") }, now)).toBe(true);
    expect(prisma.entityEvent.findFirst).not.toHaveBeenCalled();
  });
  it("follows events on a referenced entity or on a new term of the Office, with a margin for open transactions", async () => {
    prisma.entityEvent.findFirst.mockResolvedValue(null);
    expect(await isStale({ entityRefs: ["pos"], builtAt }, now)).toBe(false);
    expect(prisma.entityEvent.findFirst).toHaveBeenCalledWith({ select: { id: true }, where: {
      timestamp: { gt: new Date("2026-12-26T10:58:00Z") },
      OR: [{ entityId: { in: ["pos"] } }, ...["before", "after"].flatMap((side) => ["positionId", "personId"].map((key) => ({ payload: { path: [side, key], equals: "pos" } })))],
    } });
    prisma.entityEvent.findFirst.mockResolvedValue({ id: "e" });
    expect(await isStale({ entityRefs: ["pos"], builtAt }, now)).toBe(true);
  });
});
