"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import type { HitPage, PeopleSearchResult, PersonHit, PlaceHit, PlaceLookupResult } from "@/types/people-search";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { focusRing, labelCaps } from "@/components/ui/focus";
import { apiFetch } from "@/lib/api/client";
import { t } from "@/lib/i18n";

/** The API's minimum (Story 12.1): shorter queries are never sent. */
export const MIN_QUERY = 2;
const LIMIT = 10;
const DEBOUNCE_MS = 250;

export type NameSearchState =
  | { status: "idle" }
  | { status: "loading"; query: string }
  | { status: "error"; query: string }
  | { status: "done"; query: string; people: HitPage<PersonHit>; places: HitPage<PlaceHit> };

export const searchUrls = (q: string) => {
  const e = encodeURIComponent(q.trim());
  return { people: `/api/search?type=people&q=${e}&limit=${LIMIT}`, places: `/api/places/lookup?q=${e}&limit=${LIMIT}` };
};

/** Story 12.1: find a Person or a place by any common spelling, English or Hindi; results open /p/<slug> and /place/<code>. */
export function PeoplePlaceSearch() {
  const [q, setQ] = useState("");
  const [state, setState] = useState<NameSearchState>({ status: "idle" });
  const [attempt, setAttempt] = useState(0);
  const latest = useRef("");

  useEffect(() => {
    const query = q.trim();
    latest.current = query;
    if (query.length < MIN_QUERY) { setState({ status: "idle" }); return; }
    const timer = setTimeout(async () => {
      setState({ status: "loading", query });
      const urls = searchUrls(query);
      try {
        const [people, places] = await Promise.all([apiFetch<PeopleSearchResult>(urls.people), apiFetch<PlaceLookupResult>(urls.places)]);
        if (latest.current === query) setState({ status: "done", query, people, places });
      } catch {
        if (latest.current === query) setState({ status: "error", query });
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [q, attempt]);

  return (
    <section aria-labelledby="name-search" className="mb-10">
      <h2 id="name-search" className="m-0 mb-3 font-display text-xl font-semibold">{t("search.title")}</h2>
      <form role="search" onSubmit={(e) => e.preventDefault()}>
        <Input label={t("search.label")} type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} autoComplete="off" />
      </form>
      <p className="m-0 mt-1 text-sm text-ink-muted">{t("search.hint")}</p>
      <NameSearchResults state={state} onRetry={() => setAttempt((n) => n + 1)} />
    </section>
  );
}

export function NameSearchResults({ state, onRetry }: { state: NameSearchState; onRetry: () => void }) {
  const ids = { people: useId(), places: useId() };
  const status = state.status === "loading" ? t("search.loading")
    : state.status === "error" ? t("search.error")
    : state.status === "done" && !state.people.total && !state.places.total ? t("search.empty", { query: state.query }) : "";
  return (
    <div className="mt-4">
      <p role="status" aria-live="polite" className="m-0 text-sm">{status}</p>
      {state.status === "error" && <Button onClick={onRetry} className="mt-2">{t("search.retry")}</Button>}
      {state.status === "done" && (
        <div className="grid gap-6 sm:grid-cols-2">
          <HitList id={ids.people} title={t("search.people")} page={state.people} render={(p) => (
            <>
              <Link prefetch={false} href={`/p/${p.slug}`} className={`text-accent underline underline-offset-4 ${focusRing}`}>{p.name}</Link>
              <Detail parts={[p.matched && t("search.matched", { name: p.matched }), p.designation, p.state]} />
            </>
          )} itemKey={(p) => p.id} />
          <HitList id={ids.places} title={t("search.places")} page={state.places} render={(j) => (
            <>
              <Link prefetch={false} href={`/place/${j.code}`} className={`text-accent underline underline-offset-4 ${focusRing}`}>{j.name}</Link>
              <Detail parts={[j.matched && t("search.matched", { name: j.matched }), t(`search.kind.${j.kind}`), j.parent && t("search.in", { name: j.parent.name })]} />
            </>
          )} itemKey={(j) => j.code} />
        </div>
      )}
    </div>
  );
}

function HitList<T>({ id, title, page, render, itemKey }: { id: string; title: string; page: HitPage<T>; render: (hit: T) => React.ReactNode; itemKey: (hit: T) => string }) {
  if (!page.total) return null;
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className={`m-0 mb-2 text-ink-muted ${labelCaps}`}>{title}</h3>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {page.results.map((hit) => <li key={itemKey(hit)}>{render(hit)}</li>)}
      </ul>
      {page.total > page.results.length && (
        <p className="m-0 mt-2 text-sm text-ink-muted">{t("search.count", { count: page.results.length, total: page.total })}</p>
      )}
    </section>
  );
}

function Detail({ parts }: { parts: (string | null | false)[] }) {
  const text = parts.filter(Boolean).join(" · ");
  return text ? <span className="block text-sm text-ink-muted">{text}</span> : null;
}
