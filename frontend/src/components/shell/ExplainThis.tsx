"use client";

import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import { AnswerCard, AnswerCardSkeleton } from "@/components/answer/AnswerCard";
import { NoSourcedAnswer } from "@/components/answer/NoSourcedAnswer";
import type { AskState } from "@/components/answer/ask-model";
import { explainQuestion } from "./explain-model";

interface Props {
  state: AskState;
  onAsk: (question: string) => void;
  onRetry: () => void;
}

const EDITABLE = "input, textarea, [contenteditable=''], [contenteditable='true']";

/** Floating "Explain this" button on selected text; the answer opens in a Sheet. Shares AppShell's ask flow. */
export function ExplainThis({ state, onAsk, onRetry }: Props) {
  const [pop, setPop] = useState<{ question: string; x: number; y: number } | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function check() {
      const sel = window.getSelection();
      const node = sel?.anchorNode;
      const el = node instanceof Element ? node : node?.parentElement;
      const inEditable = !!el?.closest(EDITABLE) || !!document.activeElement?.matches(EDITABLE);
      const question = sel && sel.rangeCount && !sel.isCollapsed ? explainQuestion(sel.toString(), { inEditable }) : null;
      if (!question || !sel) return setPop(null);
      const r = sel.getRangeAt(0).getBoundingClientRect();
      const x = Math.min(Math.max(r.left, 8), window.innerWidth - 132);
      // Below the selection (clear of the mobile selection handles above), flipped above near the viewport bottom.
      const y = r.bottom + 56 > window.innerHeight ? Math.max(r.top - 52, 8) : r.bottom + 8;
      setPop({ question, x, y });
    }
    const onChange = () => { clearTimeout(timer); timer = setTimeout(check, 300); };
    document.addEventListener("selectionchange", onChange);
    return () => { document.removeEventListener("selectionchange", onChange); clearTimeout(timer); };
  }, []);

  return (
    <>
      {pop && !open && (
        <button
          type="button"
          // Keep the selection alive through the tap.
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => { onAsk(pop.question); setOpen(true); setPop(null); }}
          style={{ left: pop.x, top: pop.y }}
          className="fixed z-50 min-h-11 min-w-11 cursor-pointer rounded-card border border-ink bg-ink px-3 text-sm font-medium text-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          {t("explain.button")}
        </button>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} label={t("explain.label")}>
        {state.phase === "loading" && <AnswerCardSkeleton question={state.question} />}
        {state.phase === "error" && (
          <div role="alert">
            <p className="m-0 text-sm">{t(state.reason === "timeout" ? "error.timeout" : "error.generic")}</p>
            <Button className="mt-2" onClick={onRetry}>{t("error.retry")}</Button>
          </div>
        )}
        {state.phase === "done" && (state.result.status === "answered"
          ? <AnswerCard card={state.result.card} onFollowUp={onAsk} />
          : <NoSourcedAnswer question={state.result.question} nearest={state.result.nearest} />)}
      </Sheet>
    </>
  );
}
