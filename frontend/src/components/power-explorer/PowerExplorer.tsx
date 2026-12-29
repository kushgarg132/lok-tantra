"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { todayInIndia, usePowerExplorerStore } from "@/store/powerExplorerStore";
import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";
import { labelCaps } from "@/components/ui/focus";
import { useTheme } from "@/components/providers/ThemeProvider";
import { GraphSkeleton } from "./GraphSkeleton";
import { SheetStack } from "@/components/ui/sheet-stack";
import { CANVAS_BG, canvasTheme } from "./graph-model";
import { TimeTravelScrubber } from "./TimeTravelScrubber";

// The profile sheet and citation panel (and motion with them) load on first use, not with the page.
const ProfileSheet = dynamic(() => import("./ProfileSheet").then((m) => m.ProfileSheet), { ssr: false });
const CitationPanel = dynamic(() => import("./CitationPanel").then((m) => m.CitationPanel), { ssr: false });
const SearchOverlay = dynamic(() => import("./SearchOverlay").then((m) => m.SearchOverlay), { ssr: false });

function SearchIcon() {
  return (
    <svg aria-hidden viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="8.5" cy="8.5" r="5.5" />
      <line x1="13" y1="13" x2="17.5" y2="17.5" strokeLinecap="round" />
    </svg>
  );
}

// Cytoscape needs the DOM: client-only, in its own chunk (Architecture Decision 6).
const PowerExplorerGraph = dynamic(() => import("./PowerExplorerGraph").then((m) => m.PowerExplorerGraph), {
  ssr: false,
  loading: () => <GraphSkeleton />,
});

function LoadNotice({ onRetry, busy, message = "Could not load the latest graph." }: { onRetry: () => void; busy: boolean; message?: string }) {
  return (
    <div role="alert" className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-2 text-sm shadow-xs dark:border-navy-700 dark:bg-navy-800/95">
      <span>{message}</span>
      <button
        type="button"
        onClick={onRetry}
        disabled={busy}
        className="min-h-11 min-w-11 rounded-lg bg-navy-500 px-4 font-medium text-white disabled:opacity-60 dark:bg-navy-300 dark:text-navy-900"
      >
        {busy ? "Retrying…" : "Retry"}
      </button>
    </div>
  );
}

/** The date bar's text: the date the canvas shows, marked when the server has not confirmed it (Story 3.5). */
export const dateLine = (date: string, unverified: boolean) =>
  `${t("explorer.dateLine", { date })}${unverified ? ` ${t("explorer.unverifiedTag")}` : ""}`;

/** Power Explorer: loads the graph on mount and switches between skeleton, graph and the load-failure notice. */
export function PowerExplorer() {
  const {
    nodes, isLoading, error, loadGraph, focusedNodeId, expandingNodeIds, expandError, expandNode, citation, profile,
    loadedDate, setActiveDate, notice, unverifiedDate, verifyError, retryVerify, scrubDate,
  } = usePowerExplorerStore();
  // The date the canvas shows: a release the server did not confirm stays on screen, marked (Story 3.5, AC 5).
  const shownDate = unverifiedDate ?? loadedDate;
  const [requested, setRequested] = useState(false);
  // Search (Story 4.2): mounted on first open, then kept, so closing hands focus back to the trigger.
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchUsed, setSearchUsed] = useState(false);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  // Read after mount: the server render has no "today" in the browser's sense, so no hydration mismatch.
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(todayInIndia()), []);
  const bg = { backgroundColor: CANVAS_BG[canvasTheme(useTheme().resolvedTheme)] };

  useEffect(() => {
    // Back from /constitution: the graph for this date is still in the store, keep it (focus, expansions).
    const s = usePowerExplorerStore.getState();
    if (s.nodes.length > 0 && s.loadedDate === s.activeDate) setRequested(true);
    else loadGraph().finally(() => setRequested(true));
    // Leaving the page closes the citation and profile, so Back never reopens a stale panel.
    return () => {
      usePowerExplorerStore.getState().closeCitation();
      usePowerExplorerStore.getState().closeProfile();
    };
  }, [loadGraph]);

  const retry = () => void loadGraph();
  let body;
  if (nodes.length > 0) {
    body = (
      <>
        <PowerExplorerGraph />
        {(error || expandError || verifyError) && (
          <div className="absolute inset-x-0 top-4 flex flex-col items-center gap-2 px-4">
            {error && <LoadNotice onRetry={retry} busy={isLoading} />}
            {verifyError && !error && <LoadNotice message={verifyError} onRetry={() => void retryVerify()} busy={isLoading} />}
            {expandError && focusedNodeId && (
              <LoadNotice
                message={expandError}
                onRetry={() => void expandNode(focusedNodeId)}
                busy={expandingNodeIds.includes(focusedNodeId)}
              />
            )}
          </div>
        )}
      </>
    );
  } else if (error) {
    body = <div className="flex h-full min-h-[260px] items-center justify-center p-4" style={bg}><LoadNotice onRetry={retry} busy={isLoading} /></div>;
  } else if (isLoading || !requested) {
    body = <GraphSkeleton />;
  } else {
    body = <p className="flex h-full min-h-[260px] items-center justify-center p-4 text-slate-400" style={bg}>No graph data yet.</p>;
  }

  return (
    <SheetStack>
      {/* The date the graph is drawn for (AC 9); off today, a way back. */}
      <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-1 font-body sm:px-6">
        {shownDate && <p className={`text-ink-muted ${labelCaps}`}>{dateLine(shownDate, !!unverifiedDate && !scrubDate)}</p>}
        {/* Also read out by the companion list's live region; shown here for sighted users. */}
        {notice && <p className="text-sm text-ink">{notice.text}</p>}
        {nodes.length > 0 && shownDate && (
          <Button
            variant="secondary"
            className="ml-auto shrink-0 whitespace-nowrap"
            disabled={isLoading || !!scrubDate} // mid-scrub the canvas date is about to change
            ref={searchTrigger}
            aria-label={t("explorer.search.title")} // not just "Search": the header's site search has that name
            onClick={() => { setSearchUsed(true); setSearchOpen(true); }}
          >
            <SearchIcon />{t("explorer.search.open")}
          </Button>
        )}
        {today && shownDate && shownDate !== today && (
          <Button variant="secondary" className={`${nodes.length > 0 ? "" : "ml-auto "}shrink-0 whitespace-nowrap`} onClick={() => void setActiveDate(todayInIndia())}>{t("explorer.returnToday")}</Button>
        )}
      </div>
      {/* Canvas + scrubber (3.5rem) fit the viewport, so the scrubber is never under fixed chrome: below md, ~15rem
          above plus the fixed Ask bar and bottom nav (7.5rem, as main's padding) and the safe area; from md, ~14rem above. */}
      <div className="relative h-[calc(100dvh-26rem-env(safe-area-inset-bottom))] min-h-[180px] w-full md:h-[calc(100dvh-17.5rem)]">
        {body}
        {/* Before the citation: a citation opened from the profile stacks on top of it. */}
        {profile && <ProfileSheet />}
        {citation && <CitationPanel />}
      </div>
      {searchUsed && shownDate && <SearchOverlay open={searchOpen} onOpenChange={setSearchOpen} date={shownDate} returnFocus={searchTrigger} />}
      {nodes.length > 0 && <TimeTravelScrubber />}
    </SheetStack>
  );
}
