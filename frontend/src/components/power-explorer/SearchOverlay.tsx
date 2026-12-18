"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";
import * as RD from "@radix-ui/react-dialog";
import { apiFetch } from "@/lib/api/client";
import { t } from "@/lib/i18n";
import { usePowerExplorerStore } from "@/store/powerExplorerStore";
import { Skeleton } from "@/components/ui/Skeleton";
import { focusRing, motionColors } from "@/components/ui/focus";
import type { GraphSearchResult } from "@/types/power-explorer";
import { createSearch, moveIndex, resultMeta, searchable, searchProvenance, type SearchPage, type SearchState } from "./search-model";

/** Office: rounded square; Institution: square with a ruled top (the node cards' shapes, compact). */
function TypeIcon({ type }: { type: GraphSearchResult["type"] }) {
  return (
    <svg aria-hidden viewBox="0 0 20 20" className="size-5 shrink-0 text-ink-muted">
      {type === "office" ? (
        <rect x="2.5" y="2.5" width="15" height="15" rx="4" fill="none" stroke="currentColor" strokeWidth="1.5" />
      ) : (
        <>
          <rect x="2.5" y="2.5" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <line x1="2.5" y1="7" x2="17.5" y2="7" stroke="currentColor" strokeWidth="1.5" />
        </>
      )}
    </svg>
  );
}

type ViewProps = {
  state: SearchState; date: string; active: number; listId: string;
  onChoose: (r: GraphSearchResult) => void; onMore: () => void; onRetry: () => void; onHover: (i: number) => void;
};

/** The overlay's body for each state (idle, pending, results, empty, error). Stateless, so it renders in tests. */
export function SearchResults({ state, date, active, listId, onChoose, onMore, onRetry, onHover }: ViewProps) {
  const provenance = <p className="font-mono text-[11px] text-ink-muted">{searchProvenance(date)}</p>;
  if (state.status === "idle") return <p className="px-1 font-body text-ink-muted">{t("explorer.search.idle")}</p>;
  const rows = state.results;
  return (
    <div className="flex flex-col gap-3">
      <p aria-live="polite" className="px-1 font-body text-sm text-ink-muted">
        {state.status === "empty" ? t("explorer.search.empty", { query: state.query })
          : rows.length ? t("explorer.search.count", { count: rows.length, total: state.total }) : ""}
      </p>
      {state.status === "empty" && provenance}
      {rows.length > 0 && <ul id={listId} role="listbox" aria-label={t("explorer.search.title")} className="flex flex-col gap-2">
        {rows.map((r, i) => (
          <li
            key={r.nodeId}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            onClick={() => onChoose(r)}
            onMouseMove={() => onHover(i)}
            className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-card border px-3 py-2 ${motionColors} ${
              i === active ? "border-accent bg-chip outline-solid outline-2 outline-offset-2 outline-accent" : "border-line bg-surface hover:bg-chip"}`}
          >
            <TypeIcon type={r.type} />
            <div className="min-w-0">
              <p className="font-display text-base font-semibold text-ink">{r.label}</p>
              {resultMeta(r) && <p className="font-mono text-xs text-ink">{resultMeta(r)}</p>}
              {provenance}
            </div>
          </li>
        ))}
      </ul>}
      {state.status === "pending" && (
        <div aria-hidden className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => <Skeleton key={i} height="3.5rem" />)}
        </div>
      )}
      {state.status === "error" && (
        <div role="alert" className="flex items-center gap-3 font-body text-sm">
          <span>{t("explorer.search.error")}</span>
          <button type="button" onClick={onRetry} className={`min-h-11 min-w-11 rounded-card bg-accent px-4 text-accent-ink ${focusRing}`}>
            {t("explorer.search.retry")}
          </button>
        </div>
      )}
      {state.status === "results" && rows.length < state.total && (
        <button type="button" onClick={onMore} className={`min-h-11 self-start rounded-card border border-line px-4 font-body text-sm text-ink hover:bg-chip ${motionColors} ${focusRing}`}>
          {t("explorer.search.more")}
        </button>
      )}
    </div>
  );
}

/**
 * search-overlay (Story 4.2, UX-DR11): full-bleed modal over the graph. Searches the date the canvas shows; choosing a
 * result closes the overlay, then focuses the node (graph-traverse). Closing without a choice changes nothing.
 */
export function SearchOverlay({ open, onOpenChange, date, returnFocus }: {
  open: boolean; onOpenChange: (open: boolean) => void; date: string;
  /** Gets focus on close (no Radix Trigger here, so Radix has none to return to). */
  returnFocus: RefObject<HTMLElement | null>;
}) {
  const [state, setState] = useState<SearchState>({ status: "idle" });
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const listId = useId();
  const ctl = useRef<ReturnType<typeof createSearch> | null>(null);
  ctl.current ??= createSearch({ fetchPage: (path) => apiFetch<SearchPage>(path), onState: setState });
  useEffect(() => () => ctl.current?.dispose(), []);
  // A new canvas date (a scrub or rewind while closed): the shown rows belong to the old one, search again.
  const searchedDate = useRef(date);
  useEffect(() => {
    if (searchedDate.current === date) return;
    searchedDate.current = date;
    ctl.current?.input(query, date);
  }, [date, query]);
  // Keep the highlighted row on screen as ↑/↓ move it.
  useEffect(() => {
    if (active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  // The highlight starts on the first row when results arrive, stays put on "Show more", and clears with the rows.
  useEffect(() => {
    const n = state.status === "idle" ? 0 : state.results.length;
    setActive((i) => (n === 0 ? -1 : i < 0 || i >= n ? 0 : i));
  }, [state]);

  const rows = state.status === "idle" ? [] : state.results;
  // Rows of the text in the box: in the debounce window they still belong to the previous query.
  const current = state.status !== "idle" && searchable(query) && state.query === query.trim();
  const choose = (r: GraphSearchResult) => {
    onOpenChange(false);
    void usePowerExplorerStore.getState().focusSearchResult(r.nodeId, r.label);
  };

  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        {/* z-60: above every sheet (50 + stack depth), so a stacked citation never covers the search (4.3 review). */}
        <RD.Overlay className="fixed inset-0 z-60 bg-ink/40 md:backdrop-blur-sm" />
        <RD.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => { e.preventDefault(); returnFocus.current?.focus(); }}
          // Full-bleed below md; a centred modal from md (Story 4.3, AC 3).
          className="fixed inset-0 z-60 flex flex-col gap-4 overflow-y-auto bg-surface p-4 text-ink md:inset-auto md:left-1/2 md:top-[10vh] md:max-h-[80vh] md:w-full md:max-w-[600px] md:-translate-x-1/2 md:rounded-card md:border md:border-line md:p-6"
        >
          <div className="flex items-center gap-2">
            <RD.Title className="sr-only">{t("explorer.search.title")}</RD.Title>
            <input
              type="text" // not "search": Escape would also clear it (Chromium) as it closes the overlay
              enterKeyHint="search"
              role="combobox"
              autoFocus
              value={query}
              aria-label={t("explorer.search.label")}
              aria-expanded={rows.length > 0}
              aria-controls={rows.length > 0 ? listId : undefined}
              aria-autocomplete="list"
              aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
              placeholder={t("explorer.search.label")}
              onChange={(e) => { setQuery(e.target.value); ctl.current?.input(e.target.value, date); }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((i) => moveIndex(i, e.key, rows.length));
                } else if (e.key === "Enter" && !e.nativeEvent.isComposing && current && active >= 0 && rows[active]) {
                  e.preventDefault();
                  choose(rows[active]);
                }
              }}
              className={`min-h-12 w-full rounded-card border border-line bg-surface px-4 font-body text-base text-ink placeholder:text-ink-muted ${focusRing}`}
            />
            <RD.Close aria-label={t("ui.close")} className={`flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-card text-xl hover:bg-chip ${motionColors} ${focusRing}`}>
              ×
            </RD.Close>
          </div>
          <SearchResults
            state={state} date={date} active={active} listId={listId} onChoose={choose} onHover={setActive}
            onMore={() => ctl.current?.more()} onRetry={() => ctl.current?.retry()}
          />
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}
