"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, type FormEvent } from "react";
import { SUGGESTED_QUESTIONS } from "@/data/suggested-questions";
import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { focusRing, labelCaps, motionColors } from "@/components/ui/focus";
import { AnswerCardSkeleton } from "./AnswerCardSkeleton";
import { failMessageKey } from "./ask-model";
import { useAsk } from "./useAsk";

// The card and its blocks only matter after an answer arrives; keep them out of the first load (200 KB budget).
const ShareableCard = dynamic(() => import("./ShareableCard").then((m) => m.ShareableCard));
const NoSourcedAnswer = dynamic(() => import("./NoSourcedAnswer").then((m) => m.NoSourcedAnswer));

export function AskHome() {
  const { state, ask, retry } = useAsk();
  const [q, setQ] = useState("");

  function run(question: string) {
    setQ(question);
    ask(question, new URLSearchParams(window.location.search).get("on") ?? undefined);
  }

  // A follow-up from /a/<slug> arrives as /?q=...
  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get("q");
    if (initial) run(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Make the address bar the shareable link once answered; replaceState keeps this card mounted.
  useEffect(() => {
    if (state.phase === "done" && state.result.status === "answered") {
      const on = new URLSearchParams(window.location.search).get("on");
      window.history.replaceState(null, "", `/a/${state.result.card.slug}${on ? `?on=${encodeURIComponent(on)}` : ""}`);
    }
  }, [state]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (q.trim()) run(q);
  }

  return (
    <div className="mx-auto max-w-3xl px-4 font-body py-8 md:py-12">
      <h1 className="m-0 font-display text-[34px] font-semibold leading-[1.1] tracking-[-0.02em] md:text-5xl">{t("home.title")}</h1>
      <p className="m-0 mt-3 text-base text-ink-muted">{t("home.lead")}</p>
      <form onSubmit={submit} className="mt-6 flex gap-2">
        <div className="flex-1">
          <Input label={t("ask.placeholder")} hideLabel placeholder={t("ask.placeholder")} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Button type="submit" className="self-end">{t("ask.submit")}</Button>
      </form>
      {state.phase === "idle" && (<>
      <p className={`m-0 mt-6 text-ink-muted ${labelCaps}`}>{t("ask.suggestedHeading")}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {SUGGESTED_QUESTIONS.map((s) => (
          <button key={s} type="button" onClick={() => run(s)} className={`min-h-11 cursor-pointer rounded-chip border border-line bg-surface px-3 text-left text-sm text-ink hover:bg-chip ${motionColors} ${focusRing}`}>{s}</button>
        ))}
      </div>
      </>)}
      <div className="mt-8">
        {state.phase === "loading" && <AnswerCardSkeleton question={state.question} />}
        {state.phase === "error" && (
          <div role="alert">
            <p className="m-0 text-sm">{t(failMessageKey(state.reason))}</p>
            <Button className="mt-2" onClick={retry}>{t("error.retry")}</Button>
          </div>
        )}
        {state.phase === "done" && (state.result.status === "answered"
          ? <ShareableCard key={state.result.card.slug} card={state.result.card} onFollowUp={run} />
          : <NoSourcedAnswer question={state.result.question} nearest={state.result.nearest} />)}
      </div>
    </div>
  );
}
