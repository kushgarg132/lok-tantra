import { describe, it, expect, vi, beforeEach } from "vitest";

const prisma = vi.hoisted(() => ({ answerCard: { upsert: vi.fn(), findUnique: vi.fn() } }));
vi.mock("@/lib/db", () => ({ prisma }));

import { saveCard, findBySlug } from "../store";
import type { AnswerCard } from "@/types/answer-card";

beforeEach(() => { vi.clearAllMocks(); });

describe("answer store", () => {
  it("saveCard resolves to the same stored card on repeat", async () => {
    const stored = { question: "q", provenance: { asOf: "2026-12-15" } } as unknown as AnswerCard;
    prisma.answerCard.upsert.mockResolvedValue({ card: stored });
    const a = await saveCard("k", { ...stored, question: "other" } as AnswerCard);
    const b = await saveCard("k", stored);
    expect(a).toBe(stored);
    expect(b).toBe(stored);
    expect(prisma.answerCard.upsert.mock.calls[0][0]).toMatchObject({ where: { key: "k" }, update: {} });
  });
  it("findBySlug returns null for unknown", async () => {
    prisma.answerCard.findUnique.mockResolvedValue(null);
    expect(await findBySlug("nope")).toBeNull();
  });
});
