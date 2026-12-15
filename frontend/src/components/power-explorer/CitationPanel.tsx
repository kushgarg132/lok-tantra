"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api/client";
import { usePowerExplorerStore } from "@/store/powerExplorerStore";
import type { ConstitutionArticleSummary } from "@/types/constitution";
import { Sheet } from "@/components/ui/Sheet";
import { articleReference, chunks, citationProvenance } from "./citation-model";

// Explainers don't change within a visit: one fetch per article number per session; null = not in the records.
const cache = new Map<string, ConstitutionArticleSummary | null>();
const BATCH = 10; // the route's maximum per request

// Requests in flight by query, so a remount (or React's dev double effect) shares one request.
const pending = new Map<string, Promise<void>>();

function fetchBatch(batch: string[]) {
  const key = batch.join(",");
  let p = pending.get(key);
  if (!p) {
    p = apiFetch<{ data: ConstitutionArticleSummary[] }>(`/api/constitution/articles?numbers=${key}`)
      .then(({ data }) => {
        const got = new Map(data.map((a) => [a.number, a]));
        batch.forEach((n) => cache.set(n, got.get(n) ?? null));
      })
      .finally(() => pending.delete(key));
    pending.set(key, p);
  }
  return p;
}

const fetchArticles = (numbers: string[]) => Promise.all(chunks(numbers, BATCH).map(fetchBatch));

/** Citation panel (FR-6, Story 1.6): the plain-language explainer of each article a citation names. */
export function CitationPanel() {
  const { citation, closeCitation } = usePowerExplorerStore();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false); // stays true during a retry, so the notice and its button stay put
  const [attempt, setAttempt] = useState(0);
  const [, rerender] = useState(0);
  const seqRef = useRef(0);

  useEffect(() => {
    if (!citation) return;
    const missing = citation.articles.filter((a) => !cache.has(a));
    if (missing.length === 0) return;
    const seq = ++seqRef.current;
    setLoading(true);
    fetchArticles(missing)
      .then(() => { if (seq === seqRef.current) setFailed(false); })
      .catch((err) => {
        console.error("[citation-panel]", err);
        if (seq === seqRef.current) setFailed(true);
      })
      .finally(() => {
        if (seq !== seqRef.current) return;
        setLoading(false);
        rerender((n) => n + 1); // cache filled
      });
  }, [citation, attempt]);

  if (!citation) return null;
  return (
    <Sheet
      key={citation.seq} // each citation opens fresh: half snap, top of the body, focus on ×, its own opener
      open
      onClose={closeCitation}
      label="Constitutional citation"
      returnFocus={citation.opener}
      accent={<div aria-hidden className="h-1 shrink-0 bg-chakra-400" />}
      footer={<p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{citationProvenance(citation.date)}</p>}
    >
      <div className="flex flex-col gap-5 pt-1">
        <p className="pr-10 text-sm text-slate-500 dark:text-slate-400">Constitutional basis of {citation.label}</p>
        {failed && citation.articles.some((a) => !cache.has(a)) && (
          <div role="alert" className="flex items-center gap-3 text-sm">
            <span>Could not load the explainer.</span>
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              disabled={loading}
              className="min-h-11 min-w-11 rounded-lg bg-navy-500 px-4 font-medium text-white disabled:opacity-60 dark:bg-navy-300 dark:text-navy-900"
            >
              {loading ? "Retrying…" : "Retry"}
            </button>
          </div>
        )}
        {citation.articles.map((a) => {
          const known = cache.has(a);
          const art = cache.get(a);
          return (
            <section key={a} aria-labelledby={`cite-${a}`} className="space-y-2">
              <h2 id={`cite-${a}`} className="font-mono text-sm font-semibold text-chakra-700 dark:text-chakra-300">
                {articleReference(a, citation.text)}
              </h2>
              {!known ? (
                !failed && (
                  <div aria-hidden className="space-y-2">
                    <div className="h-4 w-2/3 animate-pulse rounded-sm bg-slate-200 dark:bg-navy-700" />
                    <div className="h-3 w-full animate-pulse rounded-sm bg-slate-200 dark:bg-navy-700" />
                    <div className="h-3 w-5/6 animate-pulse rounded-sm bg-slate-200 dark:bg-navy-700" />
                  </div>
                )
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
    </Sheet>
  );
}
