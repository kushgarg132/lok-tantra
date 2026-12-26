"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import type { AskRequest, AskResult } from "@/types/answer-card";
import { ApiError, apiFetch } from "@/lib/api/client";
import { askReducer, classifyFailure, type AskState } from "./ask-model";

/** ctrl.signal plus a timeout; AbortSignal.any is missing before iOS 17.4. */
function withTimeout(ctrl: AbortController, ms: number): AbortSignal {
  if (typeof AbortSignal.any === "function") return AbortSignal.any([ctrl.signal, AbortSignal.timeout(ms)]);
  const id = setTimeout(() => ctrl.abort(new DOMException("timed out", "TimeoutError")), ms);
  ctrl.signal.addEventListener("abort", () => clearTimeout(id), { once: true });
  return ctrl.signal;
}

export function useAsk(): { state: AskState; ask(question: string, on?: string, pick?: string): void; retry(): void } {
  const [state, dispatch] = useReducer(askReducer, { phase: "idle" } as AskState);
  const abort = useRef<AbortController | null>(null);
  const last = useRef<{ on?: string; pick?: string }>({});
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => () => abort.current?.abort(), []);

  const ask = useCallback((question: string, on?: string, pick?: string) => {
    const q = question.trim();
    if (!q) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    last.current = { on, pick };
    dispatch({ type: "submit", question: q });
    try {
    const body: AskRequest = { question: q, on, pick }; // JSON drops the undefined ones
    apiFetch<AskResult>("/api/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: withTimeout(ctrl, 20_000),
    }).then(
      (result) => { if (abort.current === ctrl) dispatch({ type: "result", result }); },
      (err: unknown) => {
        if (abort.current !== ctrl) return; // stale: a newer ask owns the state
        const timedOut = err instanceof Error && err.name === "TimeoutError";
        dispatch({ type: "fail", reason: classifyFailure(err instanceof ApiError ? err.status : null, timedOut) });
      },
    );
    } catch {
      if (abort.current === ctrl) dispatch({ type: "fail", reason: "network" });
    }
  }, []);

  const retry = useCallback(() => {
    const s = stateRef.current;
    if (s.phase === "error") ask(s.question, last.current.on, last.current.pick);
  }, [ask]);

  return { state, ask, retry };
}
