"use client";

import { useState, type FormEvent } from "react";
import { SUGGESTED_QUESTIONS } from "@/data/suggested-questions";
import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { focusRing, motionColors } from "@/components/ui/focus";
import { AnswerCard, AnswerCardSkeleton } from "@/components/answer/AnswerCard";
import { AskOutcome } from "@/components/answer/AskOutcome";
import { failMessageKey, type AskState } from "@/components/answer/ask-model";
import { matchSuggestions } from "./suggest";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: AskState;
  onAsk: (question: string, pick?: string) => void;
  onRetry: () => void;
}

export function CommandDialog({ open, onOpenChange, state, onAsk, onRetry }: Props) {
  const [q, setQ] = useState("");
  const suggestions = matchSuggestions(SUGGESTED_QUESTIONS, q);
  function submit(e: FormEvent) {
    e.preventDefault();
    onAsk(q);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("shell.search")}>
      <form onSubmit={submit} className="flex gap-2">
        <div className="flex-1">
          <Input label={t("ask.placeholder")} hideLabel placeholder={t("ask.placeholder")} data-autofocus="" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Button type="submit" className="self-end">{t("ask.submit")}</Button>
      </form>
      <div className="mt-4 max-h-[60vh] overflow-y-auto">
        {state.phase === "idle" && (
          <ul className="m-0 list-none p-0">
            {suggestions.map((s) => (
              <li key={s}>
                <button type="button" onClick={() => { setQ(s); onAsk(s); }} className={`min-h-11 w-full cursor-pointer border-b border-line-soft px-1 text-left text-sm text-ink hover:bg-chip ${motionColors} ${focusRing}`}>{s}</button>
              </li>
            ))}
          </ul>
        )}
        {state.phase === "loading" && <AnswerCardSkeleton question={state.question} />}
        {state.phase === "error" && (
          <div role="alert">
            <p className="m-0 text-sm">{t(failMessageKey(state.reason))}</p>
            <Button className="mt-2" onClick={onRetry}>{t("error.retry")}</Button>
          </div>
        )}
        {state.phase === "done" && (state.result.status === "answered"
          ? <AnswerCard card={state.result.card} onFollowUp={(f) => { setQ(f); onAsk(f); }} />
          : <AskOutcome result={state.result} onAsk={(f, pick) => { setQ(f); onAsk(f, pick); }} />)}
      </div>
    </Dialog>
  );
}
