"use client";

import { useMemo, useState } from "react";
import type { PartyResult, StateResult } from "./ElectionDashboard";

const SEATS_PER_ROW = [28, 36, 44, 52, 60, 69, 77, 85, 92];
const R_MIN = 75, R_STEP = 22, CX = 280, CY = 285;

function generateParliamentDots(parties: PartyResult[]) {
  const positions: { x: number; y: number }[] = [];
  for (let row = 0; row < SEATS_PER_ROW.length; row++) {
    const r = R_MIN + row * R_STEP;
    const n = SEATS_PER_ROW[row];
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const angle = Math.PI * (1 - t);
      positions.push({ x: CX + r * Math.cos(angle), y: CY - r * Math.sin(angle) });
    }
  }
  positions.sort((a, b) => a.x !== b.x ? a.x - b.x : a.y - b.y);

  const dots: { x: number; y: number; color: string; party: string }[] = [];
  let idx = 0;
  for (const p of parties) {
    for (let s = 0; s < p.seats; s++) {
      const pos = positions[idx++];
      if (pos) dots.push({ ...pos, color: p.color, party: p.party });
    }
  }
  return dots;
}

interface Props {
  parties: PartyResult[];
  stateResults: StateResult[];
}

// Story 13.8 (D32): no geographic map here. The repo has no Government of India (Survey of India)
// outline, so the Elections hub shows seats as a hemicycle diagram and a table, never a boundary.
export function ParliamentSeats({ parties, stateResults }: Props) {
  const [view, setView] = useState<"parliament" | "states">("parliament");
  const dots = useMemo(() => generateParliamentDots(parties), [parties]);

  const totalSeats = parties.reduce((s, p) => s + p.seats, 0);
  const ndaParties = ["BJP", "JDU", "TDP", "SS", "LJP", "NDA"];
  const indiaParties = ["INC", "SP", "TMC", "DMK", "AAP", "Left", "INDIA"];
  const ndaSeats = parties.filter(p => ndaParties.includes(p.party)).reduce((s, p) => s + p.seats, 0);
  const indiaSeats = parties.filter(p => indiaParties.includes(p.party)).reduce((s, p) => s + p.seats, 0);
  const otherSeats = totalSeats - ndaSeats - indiaSeats;

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {(["parliament", "states"] as const).map((v) => (
          <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v}
            className={`px-4 py-1.5 text-sm rounded-lg font-medium transition-colors ${view === v ? "bg-saffron-500 text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"}`}>
            {v === "parliament" ? "Parliament Diagram" : "State Results"}
          </button>
        ))}
      </div>

      {view === "parliament" ? (
        <div className="card p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display font-bold text-lg text-slate-900 dark:text-slate-100">18th Lok Sabha — {totalSeats} Seats</h3>
            <div className="flex gap-4 text-xs">
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#FF9933]" /><b>NDA {ndaSeats}</b></span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#1565C0]" /><b>INDIA {indiaSeats}</b></span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#9CA3AF]" /><b>Others {otherSeats}</b></span>
            </div>
          </div>

          <svg viewBox="0 0 560 295" className="w-full max-w-2xl mx-auto" role="img"
            aria-label={`Lok Sabha seats by party: ${parties.map(p => `${p.party} ${p.seats}`).join(", ")}`}>
            <line x1="280" y1="30" x2="280" y2="285" stroke="#94a3b8" strokeWidth="1" strokeDasharray="4 3" />
            <text x="284" y="44" fontSize="9" fill="#94a3b8">Majority 272</text>
            {dots.map((d, i) => (
              <circle key={i} cx={d.x} cy={d.y} r={3.8} fill={d.color} opacity={0.9}>
                <title>{d.party}</title>
              </circle>
            ))}
          </svg>

          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-[11px]">
            {parties.filter(p => p.seats >= 5).map(p => (
              <span key={p.party} className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: p.color }} />
                {p.party} {p.seats}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <StateResultsGrid stateResults={stateResults} />
      )}
    </div>
  );
}

export function StateResultsGrid({ stateResults }: { stateResults: StateResult[] }) {
  const sorted = [...stateResults].sort((a, b) => b.seats - a.seats);

  return (
    <div className="card p-6 space-y-4">
      <h3 className="font-display font-bold text-lg text-slate-900 dark:text-slate-100">State-wise 2024 Results</h3>
      <table className="w-full text-xs">
        <caption className="sr-only">Lok Sabha 2024 seats won by alliance in each State and UT, with turnout</caption>
        <thead>
          <tr className="text-left text-slate-400">
            <th scope="col" className="font-normal pb-1 w-32">State / UT</th>
            <th scope="col" className="font-normal pb-1"><span className="sr-only">Share of seats</span></th>
            <th scope="col" className="font-normal pb-1 text-right">NDA</th>
            <th scope="col" className="font-normal pb-1 text-right">INDIA</th>
            <th scope="col" className="font-normal pb-1 text-right">Others</th>
            <th scope="col" className="font-normal pb-1 text-right">Seats</th>
            <th scope="col" className="font-normal pb-1 text-right">Turnout</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((s) => (
            <tr key={s.code}>
              <th scope="row" className="py-1 pr-3 font-normal text-left text-slate-700 dark:text-slate-300 truncate max-w-32">{s.state}</th>
              <td className="py-1 w-full min-w-24">
                <div className="h-5 rounded-lg overflow-hidden flex bg-slate-100 dark:bg-slate-800" aria-hidden="true">
                  {s.ndaSeats > 0 && <div style={{ width: `${(s.ndaSeats / s.seats) * 100}%`, backgroundColor: "#FF9933" }} className="h-full" />}
                  {s.indiaSeats > 0 && <div style={{ width: `${(s.indiaSeats / s.seats) * 100}%`, backgroundColor: "#1565C0" }} className="h-full" />}
                  {s.otherSeats > 0 && <div style={{ width: `${(s.otherSeats / s.seats) * 100}%`, backgroundColor: "#64748B" }} className="h-full" />}
                </div>
              </td>
              <td className="py-1 pl-2 text-right tabular-nums">{s.ndaSeats}</td>
              <td className="py-1 pl-2 text-right tabular-nums">{s.indiaSeats}</td>
              <td className="py-1 pl-2 text-right tabular-nums">{s.otherSeats}</td>
              <td className="py-1 pl-2 text-right tabular-nums font-bold text-slate-700 dark:text-slate-300">{s.seats}</td>
              <td className="py-1 pl-2 text-right tabular-nums text-slate-400">{s.turnout}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center gap-4 text-xs text-slate-400 pt-1">
        <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-[#FF9933]" /> NDA</span>
        <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-[#1565C0]" /> INDIA</span>
        <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-[#64748B]" /> Others</span>
      </div>
    </div>
  );
}
