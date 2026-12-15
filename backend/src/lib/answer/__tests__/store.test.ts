import { describe, it, expect, vi, beforeEach } from "vitest";

const prisma = vi.hoisted(() => ({ answerCard: { create: vi.fn(), findUnique: vi.fn() } }));
vi.mock("@/lib/db", () => ({ prisma }));

import { Prisma } from "@prisma/client";
import { saveCard, findBySlug } from "../store";
import type { AnswerCard } from "@/types/answer-card";

beforeEach(() => { vi.clearAllMocks(); });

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
});
