"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef } from "react";
import { longDate, stopIndexAt, type Stop } from "@/lib/power/power-model";
import { Button } from "@/components/ui/Button";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";

/** Steps through every dated event and change of holder. `onMove` runs while moving, `onRelease` when it stops. */
export function DateSlider({ stops, date, today, onMove, onRelease }: { stops: Stop[]; date: string; today: string; onMove: (date: string) => void; onRelease: () => void }) {
  const i = stopIndexAt(stops, date);
  const stop = stops[i];
  const last = stops.length - 1;
  const input = useRef<HTMLInputElement>(null);
  const release = useRef(onRelease);
  useEffect(() => { release.current = onRelease; });
  // React's onChange is the browser's "input"; the browser's "change" comes once, on release.
  useEffect(() => {
    const el = input.current;
    const done = () => release.current();
    el?.addEventListener("change", done);
    return () => el?.removeEventListener("change", done);
  }, []);
  const jump = (to: number) => { onMove(stops[to].date); setTimeout(() => release.current(), 0); };
  const label = stop.date === date ? stop.label : t("power.date.before", { label: stop.label });

  const day = (stop.date === date && stop.about) || longDate(date);

  return (
    <div className="surface-solid mt-8 rounded-card px-4 py-3">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <p className="m-0 font-display text-lg font-medium tabular-nums">{day}</p>
        {date !== today && <Button variant="secondary" onClick={() => jump(last)}>{t("power.date.today")}</Button>}
      </div>
      <div className="flex items-center gap-1">
        <Button variant="ghost" className="px-0" aria-label={t("power.date.previous")} disabled={i === 0} onClick={() => jump(stop.date < date ? i : i - 1)}><ChevronLeft aria-hidden className="size-5" strokeWidth={1.75} /></Button>
        <input
          ref={input}
          type="range"
          min={0}
          max={last}
          step={1}
          value={i}
          onChange={(e) => onMove(stops[Number(e.target.value)].date)}
          aria-label={t("power.date.label")}
          aria-valuetext={`${day}, ${label}`}
          className={`h-11 min-w-0 flex-1 cursor-pointer rounded-full accent-accent ${focusRing}`}
        />
        <Button variant="ghost" className="px-0" aria-label={t("power.date.next")} disabled={i === last} onClick={() => jump(i + 1)}><ChevronRight aria-hidden className="size-5" strokeWidth={1.75} /></Button>
      </div>
      {/* Room for the longest event, so the page does not jump while the slider moves. */}
      <div className="min-h-24 text-sm sm:min-h-14">
        <p className="m-0 font-semibold">{label}</p>
        {stop.detail && <p className="m-0 mt-1 max-w-[75ch] text-ink-muted">{stop.detail}</p>}
      </div>
    </div>
  );
}
