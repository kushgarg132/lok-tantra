import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { KnowledgeChunk } from "@/types/rag";

const create = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => ({
  default: class { messages = { create }; },
}));

import { generateAnswerCard, ANSWER_MODEL } from "../generate";

const chunk: KnowledgeChunk = {
  id: "c75", title: "Article 75: Council of Ministers", category: "constitution" as KnowledgeChunk["category"],
  content: "The Prime Minister is appointed by the President. The Council of Ministers aids the President. It is collectively responsible to the Lok Sabha. " + "x".repeat(300),
  keywords: [], articleRefs: ["75"], confidence: "high",
};
const chunks = [chunk];
const card = (over: object = {}) => ({
  shortAnswer: "The President appoints the Prime Minister.",
  block: { type: "article", ref: "Art. 75", quote: "The Prime Minister is appointed by the President.", highlight: "appointed by the President" },
  why: "Article 75 says so.", citationRefs: ["75"], followUps: ["a?", "b?", "c?"], ...over,
});
const reply = (o: unknown, stop_reason = "end_turn") =>
  create.mockResolvedValue({ stop_reason, content: [{ type: "text", text: JSON.stringify(o) }] });

beforeEach(() => { create.mockReset(); process.env.ANTHROPIC_API_KEY = "k"; });
afterEach(() => { delete process.env.ANTHROPIC_API_KEY; });

describe("generateAnswerCard", () => {
  it("builds a card whose citations come only from retrieved chunks", async () => {
    reply(card());
    const c = await generateAnswerCard("Who appoints the PM?", "2026-12-15", chunks);
    expect(c!.citations).toEqual([{ ref: "Art. 75", label: "Article 75", text: chunk.content.slice(0, 280), source: chunk.title }]);
    expect(c!.provenance).toEqual({ asOf: "2026-12-15", sources: [chunk.title], neutralityChecked: true });
    const args = create.mock.calls[0][0];
    expect(args.model).toBe(ANSWER_MODEL);
    expect(args.output_config.effort).toBe("low");
    expect(args).not.toHaveProperty("thinking");
  });
  it("uses the chunk title for a non-article ref", async () => {
    const other = { ...chunk, id: "c9", title: "Basic structure", articleRefs: [] };
    reply(card({ citationRefs: ["c9"] }));
    const c = await generateAnswerCard("q", "2026-12-15", [other]);
    expect(c!.citations[0]).toMatchObject({ ref: "Basic structure", label: "Basic structure" });
  });
  it("returns null when the model cites a ref no chunk carries", async () => {
    reply(card({ citationRefs: ["999"] }));
    expect(await generateAnswerCard("q", "2026-12-15", chunks)).toBeNull();
  });
  it("returns null when there are no chunks, without calling the model", async () => {
    expect(await generateAnswerCard("q", "2026-12-15", [])).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });
  it("returns null when the model output fails the schema (26-word short answer)", async () => {
    reply(card({ shortAnswer: Array(26).fill("w").join(" ") }));
    expect(await generateAnswerCard("q", "2026-12-15", chunks)).toBeNull();
  });
  it("without ANTHROPIC_API_KEY, builds an article card from the top chunk", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const c = await generateAnswerCard("q", "2026-12-15", chunks);
    expect(c!.block).toMatchObject({ type: "article", ref: "Art. 75" });
    expect(c!.followUps).toHaveLength(3);
    expect(create).not.toHaveBeenCalled();
  });
  it("treats a refusal stop_reason as no sourced answer", async () => {
    reply(card(), "refusal");
    expect(await generateAnswerCard("q", "2026-12-15", chunks)).toBeNull();
  });
  it("propagates an SDK error instead of swallowing it", async () => {
    create.mockRejectedValue(new Error("boom"));
    await expect(generateAnswerCard("q", "2026-12-15", chunks)).rejects.toThrow("boom");
  });
});
