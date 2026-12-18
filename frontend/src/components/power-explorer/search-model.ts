import { t } from "@/lib/i18n";
import { STATE_TEXT } from "./graph-model";
import type { GraphSearchResult } from "@/types/power-explorer";

// Power Explorer search (Story 4.2): query rules, row text and the debounced, latest-wins request controller. No React, no DOM.

/** The API's own minimum (GET /api/graph/search, Story 4.1): shorter queries are never sent. */
export const MIN_QUERY = 2;
export const PAGE_SIZE = 20;
export const DEBOUNCE_MS = 300;

export const searchable = (q: string) => q.trim().length >= MIN_QUERY;

export const searchPath = (q: string, date: string, offset = 0) =>
  `/api/graph/search?q=${encodeURIComponent(q.trim())}&date=${date}&limit=${PAGE_SIZE}&offset=${offset}`;

export const searchProvenance = (date: string) => t("explorer.search.provenance", { date });

/** The data line under a result's label: holder and party, or the state when nobody holds it, and why it matched. */
export function resultMeta(r: GraphSearchResult): string {
  const parts: string[] = [];
  if (r.state === "occupied") {
    if (r.occupantName) parts.push(r.partyAbbreviation ? `${r.occupantName} · ${r.partyAbbreviation}` : r.occupantName);
  } else {
    parts.push(STATE_TEXT[r.state] ?? String(r.state));
  }
  if (r.matchField === "person") parts.push(t("explorer.search.matchedHolder"));
  if (r.matchField === "party") parts.push(t("explorer.search.matchedParty"));
  return parts.join(" · ");
}

/** ↑/↓ over `count` rows, clamped; -1 when there are none. Other keys leave the index. */
export function moveIndex(i: number, key: string, count: number): number {
  if (count === 0) return -1;
  if (key === "ArrowDown") return Math.min(i + 1, count - 1);
  if (key === "ArrowUp") return Math.max(i - 1, 0);
  return i;
}

export type SearchPage = { data: GraphSearchResult[]; meta: { total: number; limit: number; offset: number } };
export type SearchState =
  | { status: "idle" }
  | { status: "pending" | "results" | "empty" | "error"; query: string; results: GraphSearchResult[]; total: number };

/**
 * Debounced search: `input` restarts the 300 ms timer; every request gets a number and only the latest may write, so
 * a slower older answer is dropped. `more` appends the next page of the same query; `retry` re-sends the last request.
 */
export function createSearch({ fetchPage, onState, delay = DEBOUNCE_MS }: {
  fetchPage: (path: string) => Promise<SearchPage>; onState: (s: SearchState) => void; delay?: number;
}) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;
  let state: SearchState = { status: "idle" };
  let last: { query: string; date: string; offset: number } | null = null;
  const emit = (s: SearchState) => { state = s; onState(s); };

  const run = async (query: string, date: string, offset: number) => {
    const mine = ++seq;
    last = { query, date, offset };
    // "Show more" keeps the rows already shown; a new query starts empty.
    const prev = offset > 0 && state.status !== "idle" ? state : null;
    const kept = prev?.results ?? [], keptTotal = prev?.total ?? 0;
    emit({ status: "pending", query, results: kept, total: keptTotal });
    try {
      const page = await fetchPage(searchPath(query, date, offset));
      if (mine !== seq) return;
      // Data can shift between pages: skip a node already shown; a page with nothing new ends the list.
      const seen = new Set(kept.map((r) => r.nodeId));
      const added = page.data.filter((r) => !seen.has(r.nodeId) && seen.add(r.nodeId));
      const results = [...kept, ...added];
      const total = offset > 0 && added.length === 0 ? results.length : page.meta.total;
      emit({ status: results.length ? "results" : "empty", query, results, total });
    } catch {
      if (mine !== seq) return;
      emit({ status: "error", query, results: kept, total: keptTotal });
    }
  };

  return {
    input(q: string, date: string) {
      clearTimeout(timer);
      seq++; // an answer still in flight belongs to an old query or date
      if (!searchable(q)) {
        last = null;
        emit({ status: "idle" });
        return;
      }
      timer = setTimeout(() => void run(q.trim(), date, 0), delay);
    },
    more() {
      if (!last || state.status !== "results" || state.results.length >= state.total) return;
      void run(last.query, last.date, state.results.length);
    },
    retry() {
      if (last) void run(last.query, last.date, last.offset);
    },
    dispose() { clearTimeout(timer); seq++; },
  };
}
