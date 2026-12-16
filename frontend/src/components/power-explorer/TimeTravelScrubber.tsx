"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { todayInIndia, usePowerExplorerStore } from "@/store/powerExplorerStore";
import { t } from "@/lib/i18n";
import { labelCaps } from "@/components/ui/focus";
import { anchorIndexAt, scrubAnchors, scrubLabel } from "./scrub-model";

/** Full cards come back after this long without a move (decision-3-1-scrub-performance.md). */
const PAUSE_MS = 150;
/** Keyboard steps fire a change each: load the graph once the keys settle. */
const KEY_COMMIT_MS = 400;
const STEP_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);

/**
 * time-travel-scrubber (Story 3.3): a range over the Tenure transition dates (anchored), 1947-08-15 to today.
 * Dragging resolves the graph on the client; release loads the server graph for the chosen date.
 */
export function TimeTravelScrubber() {
  const { nodes, tenureCache, loadedDate, scrubDate, setScrub, commitScrub } = usePowerExplorerStore();
  // After mount, like the date bar: no hydration mismatch on "today".
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(todayInIndia()), []);
  const anchors = useMemo(() => (today ? scrubAnchors(nodes, tenureCache, today) : []), [nodes, tenureCache, today]);
  const pause = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const keys = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => { clearTimeout(pause.current); clearTimeout(keys.current); }, []);

  if (!loadedDate || anchors.length < 2) return null;
  const anchor = anchors[anchorIndexAt(anchors, scrubDate ?? loadedDate)];
  const label = scrubLabel(anchor);

  const move = (i: number) => {
    const date = anchors[i].date;
    clearTimeout(pause.current);
    setScrub(date, true);
    pause.current = setTimeout(() => {
      if (usePowerExplorerStore.getState().scrubDate === date) setScrub(date, false);
    }, PAUSE_MS);
  };
  const commit = () => {
    clearTimeout(pause.current);
    clearTimeout(keys.current);
    const date = usePowerExplorerStore.getState().scrubDate;
    if (date) void commitScrub(date);
  };
  const onKeyUp = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!STEP_KEYS.has(e.key)) return;
    clearTimeout(keys.current);
    keys.current = setTimeout(commit, KEY_COMMIT_MS);
  };

  return (
    <div className="flex min-h-14 items-center gap-3 border-t border-line px-4 py-1 font-body sm:px-6">
      <label htmlFor="time-travel" className={`shrink-0 text-ink-muted ${labelCaps}`}>{t("explorer.scrubLabel")}</label>
      <span aria-hidden className="hidden shrink-0 font-mono text-xs tabular-nums text-ink-muted sm:inline">{anchors[0].date.slice(0, 4)}</span>
      <input
        id="time-travel"
        type="range"
        min={0}
        max={anchors.length - 1}
        step={1}
        value={anchorIndexAt(anchors, anchor.date)}
        aria-valuetext={anchor.approximate ? t("explorer.scrubApprox", { year: anchor.date.slice(0, 4) }) : label}
        onChange={(e) => move(Number(e.currentTarget.value))}
        onPointerUp={commit}
        onPointerCancel={commit}
        onKeyUp={onKeyUp}
        className="h-11 min-w-0 flex-1 touch-none accent-saffron-500"
      />
      <span aria-hidden className="hidden shrink-0 font-mono text-xs tabular-nums text-ink-muted sm:inline">{anchors[anchors.length - 1].date.slice(0, 4)}</span>
      {/* The readout: data font, updates on every move. Screen readers get it from aria-valuetext. */}
      <output htmlFor="time-travel" className="min-w-[10ch] shrink-0 text-right font-mono text-sm tabular-nums text-ink">{label}</output>
    </div>
  );
}
