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

export function useAsk(): { state: AskState; ask(question: string, on?: string): void; retry(): void } {
  const [state, dispatch] = useReducer(askReducer, { phase: "idle" } as AskState);
  const abort = useRef<AbortController | null>(null);
  const lastOn = useRef<string | undefined>(undefined);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => () => abort.current?.abort(), []);

  const ask = useCallback((question: string, on?: string) => {
    const q = question.trim();
    if (!q) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    lastOn.current = on;
    dispatch({ type: "submit", question: q });
    try {
    const body: AskRequest = on ? { question: q, on } : { question: q };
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
    if (s.phase === "error") ask(s.question, lastOn.current);
  }, [ask]);

  return { state, ask, retry };
}
