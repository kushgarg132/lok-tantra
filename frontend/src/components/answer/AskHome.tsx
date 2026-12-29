"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { SUGGESTED_QUESTIONS } from "@/data/suggested-questions";
import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { focusRing, labelCaps, motionColors } from "@/components/ui/focus";
import { ArticleToday, type HomeArticle } from "@/components/home/ArticleToday";
import { InOfficeToday, type HomeHolder } from "@/components/home/InOfficeToday";
import { PinLookup } from "@/components/home/PinLookup";
import { AnswerCardSkeleton } from "./AnswerCardSkeleton";
import { failMessageKey } from "./ask-model";
import { useAsk } from "./useAsk";

// The card and its blocks only matter after an answer arrives; keep them out of the first load (200 KB budget).
const ShareableCard = dynamic(() => import("./ShareableCard").then((m) => m.ShareableCard));
const AskOutcome = dynamic(() => import("./AskOutcome").then((m) => m.AskOutcome));

/** `null`: that part did not load, and its card is left out. */
export function AskHome({ holders, article, guides }: { holders: HomeHolder[] | null; article: HomeArticle | null; guides: { slug: string; title: string }[] }) {
  const { state, ask, retry } = useAsk();
  const [q, setQ] = useState("");

  function run(question: string, pick?: string) {
    setQ(question);
    ask(question, new URLSearchParams(window.location.search).get("on") ?? undefined, pick);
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
    <div className="mx-auto max-w-[1200px] px-4 font-body py-8 md:py-12">
    <div className="max-w-3xl">
      <h1 className="m-0 font-display text-[34px] font-medium leading-[1.1] tracking-[-0.02em] md:text-5xl">{t("home.title")}</h1>
      <p className="m-0 mt-3 text-lg text-ink">{t("home.lead")}</p>
      <form onSubmit={submit} className="glass glass-liquid mt-6 flex gap-2 rounded-full p-1.5">
        <div className="flex-1">
          <Input label={t("ask.placeholder")} hideLabel placeholder={t("ask.placeholder")} className="rounded-full border-transparent bg-transparent px-4" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Button type="submit" className="self-end">{t("ask.submit")}</Button>
      </form>
      {state.phase === "idle" && (<>
      <p className={`m-0 mt-8 text-ink ${labelCaps}`}>{t("ask.suggestedHeading")}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {SUGGESTED_QUESTIONS.slice(0, 2).map((s) => (
          <button key={s} type="button" onClick={() => run(s)} className={`min-h-11 cursor-pointer surface-solid rounded-3xl px-4 py-2 text-left text-sm text-ink hover:bg-chip ${motionColors} ${focusRing}`}>{s}</button>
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
          ? <ShareableCard key={state.result.card.slug} card={state.result.card} onFollowUp={(f) => run(f)} />
          : <AskOutcome result={state.result} onAsk={run} />)}
      </div>
    </div>
      {state.phase === "idle" && (
        <div className="grid gap-4 md:mt-4 lg:grid-cols-[1.15fr_1fr_1fr]">
          <PinLookup />
          {holders && <InOfficeToday holders={holders} />}
          {article && <ArticleToday article={article} />}
        </div>
      )}
      {state.phase === "idle" && (
        <nav aria-labelledby="home-guides" className="surface-clear mt-4 rounded-card p-5">
          <h2 id="home-guides" className="m-0 font-display text-2xl font-medium tracking-[-0.01em]">{t("home.guides.title")}</h2>
          <ul className="m-0 mt-2 grid list-none gap-x-8 p-0 sm:grid-cols-2 lg:grid-cols-3">
            {[...guides.map((g) => ({ href: `/guides/${g.slug}`, title: g.title })), { href: "/guides", title: t("home.guides.all") }].map((g) => (
              <li key={g.href}><Link href={g.href} prefetch={false} className={`inline-flex min-h-11 items-center text-accent underline underline-offset-4 ${focusRing}`}>{g.title}</Link></li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}
