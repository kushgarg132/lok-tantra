"use client";

import type { DistrictGate } from "@/types/audit-sample";
import { share } from "@/components/coverage/CoverageReport";
import { formatDate } from "@/components/coverage/format";
import { btn, panel } from "./ui";


type Props = { gates: DistrictGate[]; selected: string | null; busy: boolean; onDraw: (state: string) => void; onSelect: (state: string | null) => void };

/** The District Audit Gate (Story 11.3): per State its last sample, whether its District holders are public, and a new draw. */
export function DistrictGateList({ gates, selected, busy, onDraw, onSelect }: Props) {
  if (!gates.length) return <p className="text-sm text-ink-muted">No District holder is on record yet.</p>;
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {gates.map(({ state, holders, open, result: r }) => (
        <li key={state.code} className={`${panel} text-sm text-ink`}>
          <h3 className="flex flex-wrap items-center gap-x-3 text-base font-semibold text-ink">
            {state.name}
            <span className={`text-sm font-normal ${r?.passed ? "text-accent": "text-signal"}`}>{r?.passed ? "Shown to the public" : "Not shown"}</span>
          </h3>
          {r ? (
            <p className="tabular-nums">
              {r.correct} of {r.total} correct: {share(r.correct / r.total)} (95% interval {share(r.interval[0])} to {Math.ceil(r.interval[1] * 1000) / 10}%).{" "}
              {r.wrong} wrong, {r.unverified} could not be verified. Drawn {formatDate(r.drawnAt)}.
            </p>
          ) : <p>No sample checked yet.</p>}
          {open && <p className="tabular-nums text-signal">Sample of {formatDate(open.drawnAt)}: {open.unchecked} of {open.total} not checked.</p>}
          <p className="tabular-nums">{holders} current {holders === 1 ? "holder" : "holders"} to draw from.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={`${btn} aria-pressed:border-accent`} disabled={busy || !!open || !holders} onClick={() => onDraw(state.code)}>Draw a sample<span className="sr-only"> for {state.name}</span></button>
            {(r || open) && (
              <button type="button" className={`${btn} aria-pressed:border-accent`} aria-pressed={selected === state.code} onClick={() => onSelect(selected === state.code ? null : state.code)}>
                Show samples<span className="sr-only"> of {state.name}</span>
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
