import type { AskResult } from "@/types/answer-card";

export type FailReason = "timeout" | "rate_limited" | "server" | "network";

export type AskState =
  | { phase: "idle" }
  | { phase: "loading"; question: string }
  | { phase: "done"; result: AskResult }
  | { phase: "error"; question: string; reason: FailReason };

export type AskEvent =
  | { type: "submit"; question: string }
  | { type: "result"; result: AskResult }
  | { type: "fail"; reason: FailReason }
  | { type: "reset" };

export function askReducer(state: AskState, event: AskEvent): AskState {
  switch (event.type) {
    case "submit": {
      const question = event.question.trim();
      return question ? { phase: "loading", question } : state;
    }
    case "result":
      return { phase: "done", result: event.result };
    case "fail":
      return state.phase === "loading" ? { phase: "error", question: state.question, reason: event.reason } : state;
    case "reset":
      return { phase: "idle" };
  }
}

export function failMessageKey(reason: FailReason): "error.timeout" | "error.rateLimited" | "error.generic" {
  return reason === "timeout" ? "error.timeout" : reason === "rate_limited" ? "error.rateLimited" : "error.generic";
}

export function classifyFailure(status: number | null, timedOut: boolean): FailReason {
  if (timedOut) return "timeout";
  if (status === 429) return "rate_limited";
  if (status !== null && status >= 500) return "server";
  return "network";
}
