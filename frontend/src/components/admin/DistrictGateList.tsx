"use client";

import type { DistrictGate } from "@/types/audit-sample";
import { share } from "@/components/coverage/CoverageReport";
import { formatDate } from "@/components/coverage/format";

const small = "min-h-11 rounded border border-slate-700 px-3 text-sm text-slate-200 disabled:opacity-40 aria-pressed:border-amber-500";

type Props = { gates: DistrictGate[]; selected: string | null; busy: boolean; onDraw: (state: string) => void; onSelect: (state: string | null) => void };

/** The District Audit Gate (Story 11.3): per State its last sample, whether its District holders are public, and a new draw. */
export function DistrictGateList({ gates, selected, busy, onDraw, onSelect }: Props) {
  if (!gates.length) return <p className="text-sm text-slate-400">No District holder is on record yet.</p>;
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {gates.map(({ state, holders, open, result: r }) => (
        <li key={state.code} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-300">
          <h3 className="flex flex-wrap items-center gap-x-3 text-base font-semibold text-slate-100">
            {state.name}
            <span className={`text-xs font-normal ${r?.passed ? "text-emerald-300" : "text-amber-300"}`}>{r?.passed ? "Shown to the public" : "Not shown"}</span>
          </h3>
          {r ? (
            <p className="tabular-nums">
              {r.correct} of {r.total} correct: {share(r.correct / r.total)} (95% interval {share(r.interval[0])} to {Math.ceil(r.interval[1] * 1000) / 10}%).{" "}
              {r.wrong} wrong, {r.unverified} could not be verified. Drawn {formatDate(r.drawnAt)}.
            </p>
          ) : <p>No sample checked yet.</p>}
          {open && <p className="tabular-nums text-amber-300">Sample of {formatDate(open.drawnAt)}: {open.unchecked} of {open.total} not checked.</p>}
          <p className="tabular-nums">{holders} current {holders === 1 ? "holder" : "holders"} to draw from.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={small} disabled={busy || !!open || !holders} onClick={() => onDraw(state.code)}>Draw a sample<span className="sr-only"> for {state.name}</span></button>
            {(r || open) && (
              <button type="button" className={small} aria-pressed={selected === state.code} onClick={() => onSelect(selected === state.code ? null : state.code)}>
                Show samples<span className="sr-only"> of {state.name}</span>
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
