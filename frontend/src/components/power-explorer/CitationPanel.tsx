"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api/client";
import { usePowerExplorerStore } from "@/store/powerExplorerStore";
import type { ConstitutionArticleSummary } from "@/types/constitution";
import { Sheet } from "@/components/ui/Sheet";
import { articleReference, citationProvenance } from "./citation-model";

// Explainers don't change within a visit: one fetch per article number per session.
const cache = new Map<string, ConstitutionArticleSummary | null>();

type Load = { state: "loading" } | { state: "error" } | { state: "ready" };

/** Citation panel (FR-6, Story 1.6): the plain-language explainer of each article a citation names. */
export function CitationPanel() {
  const { citation, closeCitation, activeDate } = usePowerExplorerStore();
  const [load, setLoad] = useState<Load>({ state: "ready" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!citation) return;
    const missing = citation.articles.filter((a) => !cache.has(a));
    if (missing.length === 0) { setLoad({ state: "ready" }); return; }
    let live = true;
    setLoad({ state: "loading" });
    apiFetch<{ data: ConstitutionArticleSummary[] }>(`/api/constitution/articles?numbers=${missing.join(",")}`)
      .then(({ data }) => {
        const got = new Map(data.map((a) => [a.number, a]));
        missing.forEach((n) => cache.set(n, got.get(n) ?? null)); // null = not in the records
        if (live) setLoad({ state: "ready" });
      })
      .catch((err) => {
        console.error("[citation-panel]", err);
        if (live) setLoad({ state: "error" });
      });
    return () => { live = false; };
  }, [citation, attempt]);

  return (
    <Sheet
      open={!!citation}
      onClose={closeCitation}
      label="Constitutional citation"
      accent={<div aria-hidden className="h-1 shrink-0 bg-chakra-400" />}
      footer={<p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{citationProvenance(activeDate)}</p>}
    >
      {citation && (
        <div className="flex flex-col gap-5 pt-1">
          <p className="pr-10 text-sm text-slate-500 dark:text-slate-400">Constitutional basis of {citation.label}</p>
          {citation.articles.map((a) => {
            const art = cache.get(a);
            return (
              <section key={a} aria-labelledby={`cite-${a}`} className="space-y-2">
                <h2 id={`cite-${a}`} className="font-mono text-sm font-semibold text-chakra-700 dark:text-chakra-300">
                  {articleReference(a, citation.text)}
                </h2>
                {load.state === "loading" && !cache.has(a) ? (
                  <div aria-hidden className="space-y-2">
                    <div className="h-4 w-2/3 animate-pulse rounded bg-slate-200 dark:bg-navy-700" />
                    <div className="h-3 w-full animate-pulse rounded bg-slate-200 dark:bg-navy-700" />
                    <div className="h-3 w-5/6 animate-pulse rounded bg-slate-200 dark:bg-navy-700" />
                  </div>
                ) : load.state === "error" && !cache.has(a) ? (
                  <div role="alert" className="flex items-center gap-3 text-sm">
                    <span>Could not load the explainer.</span>
                    <button
                      type="button"
                      onClick={() => setAttempt((n) => n + 1)}
                      className="min-h-11 min-w-11 rounded-lg bg-navy-500 px-4 font-medium text-white dark:bg-navy-300 dark:text-navy-900"
                    >
                      Retry
                    </button>
                  </div>
                ) : art ? (
                  <>
                    <h3 className="font-display text-base font-semibold">{art.title}</h3>
                    {art.isRepealed && <p className="text-sm font-medium text-slate-500">Repealed.</p>}
                    <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                      {art.explanation ?? `A plain-language explainer for Article ${a} is not in LokTantra's records yet.`}
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    A plain-language explainer for Article {a} is not in LokTantra&apos;s records yet.
                  </p>
                )}
                <Link
                  href={`/constitution?article=${encodeURIComponent(a)}`}
                  className="inline-flex min-h-11 items-center text-sm font-medium text-navy-600 underline underline-offset-2 dark:text-navy-200"
                >
                  Read Article {a} in full
                </Link>
              </section>
            );
          })}
        </div>
      )}
    </Sheet>
  );
}
