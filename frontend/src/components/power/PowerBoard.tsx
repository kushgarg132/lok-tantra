"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OFFICE_CARDS, type BoardColumn, type OfficeId } from "@/data/office-cards";
import type { PowerView } from "@/types/views/power";
import { holderAt, linksOf, parseParams, powerHref, stops as stopsOf, type PowerParams } from "@/lib/power/power-model";
import { Sheet } from "@/components/ui/Sheet";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { BoardLines } from "./BoardLines";
import { DateSlider } from "./DateSlider";
import { OfficeCardButton } from "./OfficeCardButton";
import { OfficeSearch } from "./OfficeSearch";
import { PowerTabs } from "./PowerTabs";

const OfficePanel = dynamic(() => import("./OfficePanel").then((m) => m.OfficePanel));

const COLUMNS: BoardColumn[] = ["government", "parliament", "watchdogs"];
const EMPTY: PowerView = { offices: [], events: [] };
const NO_LINKS: ReturnType<typeof linksOf> = [];

export function PowerBoard({ view, initial, today }: { view: PowerView | null; initial: PowerParams; today: string }) {
  const [office, setOffice] = useState(initial.office);
  const [date, setDate] = useState(initial.on ?? today);
  const [notice, setNotice] = useState(initial.notice);
  const [touched, setTouched] = useState(false);
  const board = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const data = view ?? EMPTY;
  const stops = useMemo(() => stopsOf(data, today), [data, today]);
  const links = useMemo(() => (office ? linksOf(office, date) : NO_LINKS), [office, date]);

  // replaceState: Back leaves the page instead of replaying every tap.
  const search = useSearchParams()?.toString() ?? "";
  const written = useRef(search);
  const write = (o: OfficeId | null, on: string) => {
    const href = powerHref({ office: o, on: on === today ? null : on });
    written.current = href.split("?")[1] ?? "";
    window.history.replaceState(null, "", href);
  };
  // A link to this same page (Power in the navigation) changes the address, not the state above.
  useEffect(() => {
    if (search === written.current) return;
    written.current = search;
    const p = parseParams(Object.fromEntries(new URLSearchParams(search)), data, today);
    setOffice(p.office);
    setDate(p.on ?? today);
    setNotice(p.notice);
  }, [search, data, today]);

  const select = useCallback((id: OfficeId | null) => {
    const card = (of: OfficeId) => board.current?.querySelector<HTMLElement>(`[data-office="${of}"]`) ?? null;
    if (id) opener.current = card(id);
    else if (office && !opener.current) card(office)?.focus({ preventScroll: true }); // opened by the address, so the sheet has nothing to go back to
    setTouched(true);
    setNotice(null);
    setOffice(id);
    write(id, date);
    // The bottom sheet covers the lower part of a small screen: bring the card above it.
    if (id && !matchMedia("(min-width: 1024px)").matches) {
      const el = opener.current;
      requestAnimationFrame(() => el?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
    }
     
  }, [date, today, office]);

  const name = office && OFFICE_CARDS.find((c) => c.id === office)!.name;
  const [before, after] = t("power.base").split("{link}");
  return (
    <div className={cn("mx-auto max-w-[1200px] px-4 py-8 font-body md:py-12", office && "max-lg:pb-[60dvh]")}>
      <h1 className="m-0 max-w-[18ch] text-balance font-display text-[34px] font-medium leading-[1.1] tracking-[-0.02em] md:text-5xl">{t("power.title")}</h1>
      <div className="mt-5"><PowerTabs current="board" /></div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 lg:me-[384px]">
        <p className="m-0 text-lg">{t("power.lead")}</p>
        <OfficeSearch view={data} date={date} today={today} onSelect={select} />
      </div>
      {notice && <p role="status" className="surface-solid m-0 mt-4 rounded-card px-4 py-3">{t(`power.notice.${notice}`)}</p>}
      {!view && <p role="status" className="surface-solid m-0 mt-4 rounded-card px-4 py-3">{t("power.loadFailed")}</p>}
      <p role="status" className="sr-only">
        {name && t(links.length === 1 ? "power.selected.one" : "power.selected.many", { office: name, count: links.length })}
      </p>
      {/* The panel's column is always there, so opening it moves no card. */}
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div>
          <div ref={board} className="relative grid gap-x-11 gap-y-8 lg:grid-cols-3">
            <BoardLines board={board} selected={office} links={links} />
            {COLUMNS.map((column) => (
              <section key={column} aria-labelledby={`power-${column}`}>
                <h2 id={`power-${column}`} className="m-0 font-display text-xl font-medium tracking-[-0.01em] lg:whitespace-nowrap lg:max-xl:text-base lg:max-xl:leading-7">{t(`power.column.${column}`)}</h2>
                <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-7 md:grid-cols-3 lg:grid-cols-1">
                  {OFFICE_CARDS.filter((c) => c.column === column).map((c) => {
                    const link = links.find((l) => l.other === c.id);
                    return (
                      <OfficeCardButton
                        key={c.id}
                        card={c}
                        holder={view && holderAt(c.id, view.offices.find((o) => o.id === c.id), date, today)}
                        selected={office === c.id}
                        link={link}
                        dim={!!office && office !== c.id && !link}
                        onSelect={() => select(office === c.id ? null : c.id)}
                      />
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
          <p className="surface-solid m-0 mt-8 rounded-card px-4 py-3">
            {before}<a href="/constitution" className={`inline-flex min-h-11 items-center text-accent underline underline-offset-4 ${focusRing}`}>{t("power.baseLink")}</a>{after}
          </p>
          {view && <DateSlider stops={stops} date={date} today={today} onMove={(d) => { setNotice(null); setDate(d); }} onRelease={() => write(office, date)} />}
        </div>
        <Sheet docked open={!!office} onClose={() => select(null)} label={name ?? ""} returnFocus={opener.current} focusOnOpen={touched}>
          {office && <OfficePanel key={office} id={office} office={data.offices.find((o) => o.id === office)} date={date} today={today} loaded={!!view} onSelect={select} />}
        </Sheet>
      </div>
    </div>
  );
}
