"use client";

import { useState } from "react";
import { HIGH_COURTS, STATE_NAMES, type HighCourt } from "@/data/courts";
import type { CourtChief, CourtsView } from "@/types/views/courts";
import { Input } from "@/components/ui/Input";
import { PersonPhoto } from "@/components/ui/PersonPhoto";
import { t } from "@/lib/i18n";
import { longDate } from "@/lib/power/power-model";
import { link } from "./Facts";

const fold = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z]+/g, " ").trim();
const statesOf = (h: HighCourt) => h.states.map((s) => STATE_NAMES[s]);
export const findCourts = (query: string): HighCourt[] => {
  const asked = fold(query).split(" ").filter((w) => w && w !== "of");
  if (!asked.length && query.trim()) return []; // a PIN or another script: say so, do not show all 25
  return HIGH_COURTS.filter((h) => {
    const words = fold([h.name, h.seat, ...statesOf(h)].join(" ")).split(" ");
    return asked.every((a) => words.some((w) => w.startsWith(a))); // "Odisha High Court" is the Orissa High Court
  });
};

export const Chief = ({ chief, office }: { chief: CourtChief | null; office: string }) => chief ? (
  <div className="flex items-center gap-3">
    <PersonPhoto name={chief.name} photo={chief.photo} size="sm" />
    <div className="min-w-0">
      <p className="m-0 font-semibold">{chief.name}</p>
      <p className="m-0 text-sm text-ink-muted">
        {office}. {t("courts.since", { date: longDate(chief.since) })}
        {chief.sourceUrl && <>{" "}<a href={chief.sourceUrl} aria-label={t("courts.chiefSource", { name: chief.name })} className={`inline-block py-2.5 ${link}`}>{t("courts.source")}</a></>}
      </p>
    </div>
  </div>
) : <p className="m-0 text-ink-muted">{t("courts.noChief")}</p>;

/** `high` is null when the backend gave no answer: the courts stay, and nothing is said about who heads them. */
export function HighCourtFinder({ high }: { high: CourtsView["high"] | null }) {
  const [query, setQuery] = useState("");
  const found = findCourts(query);
  return (
    <>
      <div className="mt-8 max-w-[28rem]"><Input type="search" label={t("courts.find")} autoComplete="off" maxLength={60} value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      <p role="status" className="m-0 mt-3 text-sm text-ink-muted">{found.length ? t("courts.found", { count: found.length }) : t("courts.none", { query: query.trim() })}</p>
      <ul className="m-0 mt-3 list-none p-0">
        {found.map((h) => {
          const now = high?.find((x) => x.key === h.key);
          return (
            <li key={h.key} data-court={h.key} className="grid items-center gap-x-6 gap-y-3 border-t border-line-soft py-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,0.8fr)]">
              <div>
                <h3 className="m-0 text-lg font-semibold leading-6">{h.name}</h3>
                <p className="m-0 text-sm text-ink-muted">{h.seat}. {t("courts.serves", { states: statesOf(h).join(", ") })}</p>
              </div>
              {high ? <Chief chief={now?.chief ?? null} office={t("courts.chief")} /> : <span />}
              <p className="m-0 tabular-nums">
                {t("courts.posts", { count: h.strength ?? 0 })}
                {now?.judges && <span className="block text-sm text-ink-muted">{t("courts.onRecord", { count: now.judges })}</span>}
              </p>
            </li>
          );
        })}
      </ul>
    </>
  );
}
