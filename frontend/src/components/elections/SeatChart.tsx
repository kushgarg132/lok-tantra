"use client";

import { useMemo, useState } from "react";
import type { LsParty } from "@/types/views/ls-results";
import { seatDots } from "@/lib/elections/seat-dots";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const FIRST = 8;
const path = (dots: [number, number][]) => dots.map(([x, y]) => `M${x} ${y}h0`).join("");

/** The House as dots, all alike; the party chosen in the table lights up. It opens on the largest party, whichever that is. */
export function SeatChart({ parties }: { parties: LsParty[] }) {
  const [code, setCode] = useState(parties[0]?.code);
  const [all, setAll] = useState(false);
  const total = parties.reduce((n, p) => n + p.seats, 0);
  const dots = useMemo(() => seatDots(total), [total]);
  const at = Math.max(0, parties.findIndex((p) => p.code === code));
  const from = parties.slice(0, at).reduce((n, p) => n + p.seats, 0);
  const party = parties[at];
  if (!party) return null;
  const to = from + party.seats;
  return (
    <div className="mt-6 grid items-start gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <figure className="m-0 lg:sticky lg:top-28">
        <svg viewBox="0 0 1000 520" role="img" aria-label={t("elections.chartLabel", { party: party.name, seats: party.seats, total })} className="block w-full" fill="none" strokeWidth={21} strokeLinecap="round">
          <path className="stroke-ink opacity-20" d={path([...dots.slice(0, from), ...dots.slice(to)])} />
          <path className="stroke-accent" d={path(dots.slice(from, to))} />
        </svg>
        <figcaption aria-live="polite" className="-mt-8 text-center sm:-mt-16">
          <span className="block font-display text-5xl font-medium leading-none tracking-[-0.02em] tabular-nums sm:text-6xl">{party.seats}</span>
          <span className="mx-auto mt-2 block max-w-[24ch] leading-5">{party.name}</span>
          <span className="mt-1 block text-sm text-ink-muted">{t("elections.ofSeats", { total, majority: Math.floor(total / 2) + 1 })}</span>
        </figcaption>
      </figure>
      <div>
        <table className="w-full border-collapse">
          <caption className="pb-3 text-start text-ink-muted">{t("elections.pickParty")}</caption>
          <thead className="text-sm text-ink-muted">
            <tr><th scope="col" className="pb-2 text-start font-normal">{t("elections.party")}</th><th scope="col" className="pb-2 text-end font-normal">{t("elections.seats")}</th><th scope="col" className="pb-2 text-end font-normal">{t("elections.votes")}</th></tr>
          </thead>
          <tbody>
            {parties.map((p, i) => (
              <tr key={p.code} data-party={p.code} className={cn("border-t border-line-soft", !all && i >= FIRST && "hidden")}>
                <th scope="row" className="p-0 text-start font-normal">
                  <button type="button" aria-pressed={p.code === party.code} onClick={() => setCode(p.code)} className={cn("flex min-h-11 w-full cursor-pointer items-center gap-3 py-2 text-start leading-5 hover:underline", focusRing, p.code === party.code && "font-semibold")}>
                    <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", p.code === party.code ? "bg-accent" : "bg-ink opacity-20")} />{p.name}
                  </button>
                </th>
                <td className="ps-3 text-end font-semibold tabular-nums">{p.seats}</td>
                <td className="ps-3 text-end tabular-nums text-ink-muted">{p.share.toFixed(2)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
        {parties.length > FIRST && !all && (
          <button type="button" onClick={() => setAll(true)} className={`flex min-h-11 w-full cursor-pointer items-center border-t border-line-soft text-start font-semibold text-accent ${focusRing}`}>{t("elections.more", { n: parties.length - FIRST })}</button>
        )}
      </div>
    </div>
  );
}
