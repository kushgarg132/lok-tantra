"use client";

import { useState } from "react";
import type { Question } from "@/data/guides";
import { SourceLine } from "@/components/power/Facts";
import { focusRing, motionColors } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export const Result = ({ q, chosen }: { q: Question; chosen: number }) => (
  <>
    <p className="m-0 mt-4 max-w-[65ch]">
      <strong className="font-semibold">{chosen === q.answer ? t("guides.right") : t("guides.wrong", { answer: q.options[q.answer] })}</strong> {q.why}
    </p>
    <SourceLine source={{ label: t("home.article.title", { number: q.article }), article: q.article, url: "" }} />
  </>
);

function Ask({ q }: { q: Question }) {
  const [chosen, setChosen] = useState<number | null>(null);
  return (
    <li className="border-t border-line-soft py-6">
      <h3 className="m-0 max-w-[60ch] text-lg font-semibold leading-6">{q.ask}</h3>
      <div className="mt-3 flex flex-wrap gap-2">
        {q.options.map((o, i) => (
          <button key={o} type="button" aria-pressed={chosen === i} onClick={() => setChosen(i)}
            className={cn("min-h-11 cursor-pointer rounded-3xl border px-4 py-2 text-left text-ink", chosen === i ? "border-accent bg-chip font-semibold" : "border-line bg-surface hover:bg-chip", motionColors, focusRing)}>{o}</button>
        ))}
      </div>
      {/* Always in the page, so a screen reader announces the answer when it appears. */}
      <div aria-live="polite">{chosen !== null && <Result q={q} chosen={chosen} />}</div>
    </li>
  );
}

export const Questions = ({ questions }: { questions: Question[] }) => (
  <ol className="m-0 mt-6 list-none p-0">{questions.map((q) => <Ask key={q.ask} q={q} />)}</ol>
);
