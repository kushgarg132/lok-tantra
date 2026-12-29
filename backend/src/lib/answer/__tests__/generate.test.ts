import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { KnowledgeChunk } from "@/types/rag";

const askLlm = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai/ask-llm", async (orig) => ({ ...(await orig<typeof import("@/lib/ai/ask-llm")>()), askLlm }));

import { generateAnswerCard } from "../generate";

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
const reply = (o: unknown) => askLlm.mockResolvedValue(JSON.stringify(o));

beforeEach(() => { askLlm.mockReset(); for (const k of ["URL", "API_KEY", "MODEL"]) vi.stubEnv(`OMNIROUTE_${k}`, "x"); });
afterEach(() => { vi.unstubAllEnvs(); });

describe("generateAnswerCard", () => {
  it("builds a card whose citations come only from retrieved chunks", async () => {
    reply(card());
    const c = await generateAnswerCard("Who appoints the PM?", "2026-12-15", chunks);
    expect(c!.citations).toEqual([{ ref: "Art. 75", label: "Article 75", text: chunk.content.slice(0, 280), source: chunk.title }]);
    expect(c!.provenance).toEqual({ asOf: "2026-12-15", sources: [chunk.title], neutralityChecked: true });
    expect(askLlm.mock.calls[0][0]).toMatchObject({ timeoutMs: 15_000, schema: { type: "object" } });
  });
  it("uses the chunk title for a non-article ref", async () => {
    const other = { ...chunk, id: "c9", title: "Basic structure", articleRefs: [] };
    reply(card({ citationRefs: ["c9"], block: { type: "stat", value: "1", unit: "u", label: "l" } }));
    const c = await generateAnswerCard("q", "2026-12-15", [other]);
    expect(c!.citations[0]).toMatchObject({ ref: "Basic structure", label: "Basic structure" });
  });
  it("returns null when the model cites a ref no chunk carries", async () => {
    reply(card({ citationRefs: ["999"] }));
    expect(await generateAnswerCard("q", "2026-12-15", chunks)).toBeNull();
  });
  it("returns null when there are no chunks, without calling the model", async () => {
    expect(await generateAnswerCard("q", "2026-12-15", [])).toBeNull();
    expect(askLlm).not.toHaveBeenCalled();
  });
  it("returns null when the model output fails the schema (26-word short answer)", async () => {
    reply(card({ shortAnswer: Array(26).fill("w").join(" ") }));
    expect(await generateAnswerCard("q", "2026-12-15", chunks)).toBeNull();
  });
  it("with offline: true (Ask LLM cap spent), builds the template card without calling the model", async () => {
    const c = await generateAnswerCard("q", "2026-12-15", chunks, { offline: true });
    expect(askLlm).not.toHaveBeenCalled();
    expect(c!.block).toMatchObject({ type: "article", ref: "Art. 75" });
  });
  it("without OmniRoute, builds an article card from the top chunk", async () => {
    vi.stubEnv("OMNIROUTE_URL", "");
    const c = await generateAnswerCard("q", "2026-12-15", chunks);
    expect(c!.block).toMatchObject({ type: "article", ref: "Art. 75" });
    expect(c!.followUps).toHaveLength(3);
    expect(askLlm).not.toHaveBeenCalled();
  });
  it("returns null for an invented article ref", async () => {
    reply(card({ block: { type: "article", ref: "Art. 999", quote: "The Prime Minister is appointed by the President.", highlight: "x" } }));
    expect(await generateAnswerCard("q", "2026-12-15", chunks)).toBeNull();
  });
  it("returns null for an invented quote, accepts whitespace/case differences", async () => {
    reply(card({ block: { type: "article", ref: "Art. 75", quote: "The President may dismiss anyone at will.", highlight: "" } }));
    expect(await generateAnswerCard("q", "2026-12-15", chunks)).toBeNull();
    reply(card({ block: { type: "article", ref: "Art. 75", quote: "the prime  minister is\nappointed by the president.", highlight: "NOT IN QUOTE" } }));
    const c = await generateAnswerCard("q", "2026-12-15", chunks);
    expect(c!.block).toMatchObject({ type: "article", highlight: "" });
  });
  it("drops a relation edge citationRef that is not a card citation", async () => {
    const n = (id: string) => ({ id, label: id, kind: "office" });
    reply(card({ block: { type: "relation", nodes: [n("a"), n("b"), n("c")], edges: [
      { from: "a", to: "b", label: "x", citationRef: "Art. 75" }, { from: "b", to: "c", label: "y", citationRef: "Art. 999" }] } }));
    const c = await generateAnswerCard("q", "2026-12-15", chunks);
    const edges = (c!.block as { edges: { citationRef?: string }[] }).edges;
    expect(edges.map((e) => e.citationRef)).toEqual(["Art. 75", undefined]);
  });
  it("treats a refused or cut answer (null) as no sourced answer", async () => {
    askLlm.mockResolvedValue(null);
    expect(await generateAnswerCard("q", "2026-12-15", chunks)).toBeNull();
  });
  it("propagates an LLM error instead of swallowing it", async () => {
    askLlm.mockRejectedValue(new Error("boom"));
    await expect(generateAnswerCard("q", "2026-12-15", chunks)).rejects.toThrow("boom");
  });
});
