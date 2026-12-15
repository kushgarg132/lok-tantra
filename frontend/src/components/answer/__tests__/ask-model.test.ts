import { describe, expect, it } from "vitest";
import { askReducer, classifyFailure, type AskState } from "../ask-model";
import type { AskResult } from "@/types/answer-card";

const idle: AskState = { phase: "idle" };
const result = { status: "no_sourced_answer", question: "q", nearest: [] } as AskResult;

describe("askReducer", () => {
  it("submit -> loading with trimmed question", () => {
    expect(askReducer(idle, { type: "submit", question: "  hi " })).toEqual({ phase: "loading", question: "hi" });
  });
  it("ignores an empty submit", () => {
    expect(askReducer(idle, { type: "submit", question: "  " })).toBe(idle);
  });
  it("loading -> done on result", () => {
    expect(askReducer({ phase: "loading", question: "q" }, { type: "result", result })).toEqual({ phase: "done", result });
  });
  it("loading -> error keeps the question, so retry resubmits it", () => {
    const err = askReducer({ phase: "loading", question: "q" }, { type: "fail", reason: "server" });
    expect(err).toEqual({ phase: "error", question: "q", reason: "server" });
    if (err.phase !== "error") throw new Error();
    expect(askReducer(err, { type: "submit", question: err.question })).toEqual({ phase: "loading", question: "q" });
  });
  it("reset -> idle", () => {
    expect(askReducer({ phase: "done", result }, { type: "reset" })).toEqual(idle);
  });
});

describe("classifyFailure", () => {
  it("maps each case", () => {
    expect(classifyFailure(null, true)).toBe("timeout");
    expect(classifyFailure(503, false)).toBe("server");
    expect(classifyFailure(null, false)).toBe("network");
    expect(classifyFailure(429, false)).toBe("rate_limited");
    expect(classifyFailure(500, true)).toBe("timeout");
  });
});
