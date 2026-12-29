"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { todayInIndia, usePowerExplorerStore } from "@/store/powerExplorerStore";
import { t } from "@/lib/i18n";
import { labelCaps } from "@/components/ui/focus";
import { anchorIndexAt, scrubAnchors, scrubLabel } from "./scrub-model";

/** Full cards come back after this long without a move (decision-3-1-scrub-performance.md). */
const PAUSE_MS = 150;
/** A change with no pointer held (keys, assistive tech, voice control) loads the graph once changes settle. */
const SETTLE_COMMIT_MS = 400;

type ScrubStore = {
  getScrubDate: () => string | null; setScrub: (date: string, lite: boolean) => void; commitScrub: (date: string) => unknown;
  /** False until the canvas has drawn its first layout (Story 3.5, AC 7): moves are ignored. Default: ready. */
  isReady?: () => boolean;
};

/**
 * The scrubber's timing, kept out of React so it can be tested with fake timers. A held pointer commits on release;
 * any other change commits after SETTLE_COMMIT_MS, so no path leaves the scrub uncommitted.
 */
export function scrubController(store: ScrubStore) {
  let pause: ReturnType<typeof setTimeout> | undefined;
  let settle: ReturnType<typeof setTimeout> | undefined;
  let pointerDown = false;
  let pending = false; // a move not yet committed; a later blur must not reload a date already loading
  const commit = () => {
    pointerDown = false;
    clearTimeout(pause);
    clearTimeout(settle);
    if (!pending) return;
    pending = false;
    const date = store.getScrubDate();
    if (date) void store.commitScrub(date);
  };
  return {
    pointerDown: () => { pointerDown = true; },
    commit,
    move: (date: string) => {
      if (store.isReady && !store.isReady()) return;
      pending = true;
      clearTimeout(pause);
      store.setScrub(date, true);
      pause = setTimeout(() => {
        if (store.getScrubDate() === date) store.setScrub(date, false);
      }, PAUSE_MS);
      if (!pointerDown) {
        clearTimeout(settle);
        settle = setTimeout(commit, SETTLE_COMMIT_MS);
      }
    },
    dispose: () => { clearTimeout(pause); clearTimeout(settle); },
  };
}

/**
 * time-travel-scrubber (Story 3.3): a range over the Tenure transition dates (anchored), 1947-08-15 to today.
 * Dragging resolves the graph on the client; release loads the server graph for the chosen date.
 */
export function TimeTravelScrubber() {
  const { nodes, tenureCache, loadedDate, scrubDate, setScrub, commitScrub, unverifiedDate, graphReady } = usePowerExplorerStore();
  // After mount, like the date bar: no hydration mismatch on "today".
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(todayInIndia()), []);
  const anchors = useMemo(() => (today ? scrubAnchors(nodes, tenureCache, today) : []), [nodes, tenureCache, today]);
  const ctl = useRef<ReturnType<typeof scrubController> | null>(null);
  ctl.current ??= scrubController({
    getScrubDate: () => usePowerExplorerStore.getState().scrubDate, setScrub, commitScrub,
    isReady: () => usePowerExplorerStore.getState().graphReady,
  });
  // Unmounted mid-scrub: the store is global, so drop the scrub or the graph would stay lite with overlays hidden.
  useEffect(() => () => {
    ctl.current?.dispose();
    // An unconfirmed drag goes with it; a failed verify (notice and Retry on screen) stays (3.5 review).
    usePowerExplorerStore.setState((s) => ({ scrubDate: null, scrubLite: false, unverifiedDate: s.verifyError ? s.unverifiedDate : null }));
  }, []);

  if (!loadedDate || anchors.length < 2) return null;
  const anchor = anchors[anchorIndexAt(anchors, scrubDate ?? unverifiedDate ?? loadedDate)];
  const label = scrubLabel(anchor);

  return (
    <div className="flex min-h-14 items-center gap-3 border-t border-line bg-bg px-4 py-1 font-body sm:px-6">
      <label htmlFor="time-travel" className={`shrink-0 text-ink-muted ${labelCaps}`}>{t("explorer.scrubLabel")}</label>
      <span aria-hidden className="hidden shrink-0 font-mono text-xs tabular-nums text-ink-muted sm:inline">{anchors[0].date.slice(0, 4)}</span>
      <input
        id="time-travel"
        type="range"
        min={0}
        max={anchors.length - 1}
        step={1}
        disabled={!graphReady}
        value={anchorIndexAt(anchors, anchor.date)}
        aria-valuetext={anchor.approximate ? t("explorer.scrubApprox", { year: anchor.date.slice(0, 4) }) : label}
        onChange={(e) => ctl.current!.move(anchors[Number(e.currentTarget.value)].date)}
        onPointerDown={() => ctl.current!.pointerDown()}
        onPointerUp={() => ctl.current!.commit()}
        onPointerCancel={() => ctl.current!.commit()}
        onBlur={() => ctl.current!.commit()}
        className="h-11 min-w-0 flex-1 touch-none accent-saffron-500 disabled:cursor-not-allowed disabled:opacity-50"
      />
      <span aria-hidden className="hidden shrink-0 font-mono text-xs tabular-nums text-ink-muted sm:inline">{anchors[anchors.length - 1].date.slice(0, 4)}</span>
      {/* The readout: data font, updates on every move. Screen readers get it from aria-valuetext, so no live region. */}
      <output htmlFor="time-travel" aria-live="off" className="min-w-[10ch] shrink-0 text-right font-mono text-sm tabular-nums text-ink">{label}</output>
    </div>
  );
}
