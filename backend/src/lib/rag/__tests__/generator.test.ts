import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { KnowledgeChunk } from "@/types/rag";

// Story 12.5: the assistant's RAG generation makes no LLM call past the Ask cap or with Redis down.
const take = vi.hoisted(() => vi.fn());
vi.mock("@/lib/answer/cap", () => ({ takeAskLlmCall: take }));

import { generateResponse } from "../generator";

const chunk = { id: "c21", title: "Article 21", content: "No person shall be deprived of his life or personal liberty.", articleRefs: ["21"] } as KnowledgeChunk;
let fetchMock: ReturnType<typeof vi.fn<unknown[], Promise<Response>>>;

beforeEach(() => {
  for (const k of ["URL", "API_KEY", "MODEL"]) vi.stubEnv(`OMNIROUTE_${k}`, "x");
  take.mockReset();
  fetchMock = vi.fn<unknown[], Promise<Response>>(async () => new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: "From the model [Art. 21]." } }] }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("generateResponse and the Ask LLM cap", () => {
  it("calls the model under the cap", async () => {
    take.mockResolvedValue(true);
    const r = await generateResponse("q", [], [chunk]);
    expect(r.answer).toBe("From the model [Art. 21].");
    expect(take).toHaveBeenCalledWith("assistant");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("answers from the local template, without fetch, when the cap says no (spent or Redis down)", async () => {
    take.mockResolvedValue(false);
    const r = await generateResponse("q", [], [chunk]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(r.answer).toContain("**Article 21**");
    expect(r.citations).toEqual([{ type: "article", ref: "21", label: "Article 21" }]);
  });

  it("does not count a call when OmniRoute is not configured", async () => {
    vi.stubEnv("OMNIROUTE_API_KEY", "");
    await generateResponse("q", [], [chunk]);
    expect(take).not.toHaveBeenCalled();
  });
});
