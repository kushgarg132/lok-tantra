"use client";

import { useRef, useState, type FormEvent } from "react";
import type { LsSeatPage, LsSeatRow } from "@/types/views/elections";
import { apiFetch } from "@/lib/api/client";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { t } from "@/lib/i18n";

const LIMIT = 20;
const n = (v: number) => v.toLocaleString("en-IN");

const Seat = ({ seat }: { seat: LsSeatRow }) => (
  <li className="grid gap-x-6 gap-y-1 border-t border-line-soft py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
    <div><h3 className="m-0 text-lg font-semibold leading-6">{seat.name}</h3><p className="m-0 text-ink-muted">{seat.state}</p></div>
    <div>
      <p className="m-0">{t("elections.elected")} <strong>{seat.winner ?? t("elections.noName")}</strong>{seat.party && `, ${seat.party}`}</p>
      <p className="m-0 mt-1 text-sm text-ink-muted tabular-nums">
        {seat.votes === null ? t("elections.unopposed") : t("elections.result", { votes: n(seat.votes), margin: n(seat.margin ?? 0), runnerUp: seat.runnerUp ?? t("elections.noName"), party: seat.runnerUpParty ?? "" })}
      </p>
    </div>
  </li>
);

export function SeatRows({ page, asked, more, onMore }: { page: LsSeatPage | "failed" | null; asked: string; more?: "failed"; onMore: () => void }) {
  if (!page) return null;
  if (page === "failed") return <p role="alert" className="m-0 mt-6">{t("elections.seatsFailed")}</p>;
  if (!page.total) return <p role="status" className="m-0 mt-6">{t("elections.seatsNone", { query: asked })}</p>;
  return (
    <div className="mt-6">
      <p role="status" className="m-0 pb-3 text-sm text-ink-muted">{t("elections.seatsCount", { shown: page.items.length, total: page.total })}</p>
      <ul className="m-0 list-none p-0">{page.items.map((s) => <Seat key={`${s.state}|${s.no}`} seat={s} />)}</ul>
      {page.items.length < page.total && <Button variant="secondary" className="mt-2" onClick={onMore}>{t("elections.seatsMore")}</Button>}
      {more && <p role="alert" className="m-0 mt-3">{t("elections.seatsFailed")}</p>}
    </div>
  );
}

/** The 543 results of 2024, by seat, winner or State. The State is always shown: two seats are called Aurangabad. */
export function SeatFinder({ states }: { states: string[] }) {
  const [page, setPage] = useState<LsSeatPage | "failed" | null>(null);
  const [more, setMore] = useState<"failed">();
  const [asked, setAsked] = useState({ q: "", state: "" });
  const latest = useRef(0);

  async function load(next: typeof asked, before: LsSeatRow[] = []) {
    const mine = ++latest.current;
    const query = new URLSearchParams({ limit: String(LIMIT), offset: String(before.length), ...(next.q && { q: next.q }), ...(next.state && { state: next.state }) });
    const got = await apiFetch<LsSeatPage>(`/api/views/elections/seats?${query}`).catch(() => "failed" as const);
    if (mine !== latest.current) return;
    setMore(got === "failed" && before.length ? got : undefined);
    if (got === "failed" && before.length) return; // the rows already shown stay
    setAsked(next); setPage(got === "failed" ? got : { ...got, items: [...before, ...got.items] });
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const next = { q: String(form.get("q") ?? "").trim(), state: String(form.get("state") ?? "") };
    if (next.q || next.state) void load(next);
  }
  return (
    <>
      <form role="search" onSubmit={submit} className="mt-5 grid items-end gap-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto]">
        <Input name="q" label={t("elections.seatOrWinner")} type="search" autoComplete="off" maxLength={100} />
        <div className="flex flex-col gap-1">
          <label htmlFor="seat-state" className="text-sm font-semibold text-ink-muted">{t("elections.state")}</label>
          <select id="seat-state" name="state" className="min-h-11 w-full rounded-card border border-line bg-surface px-3 text-base text-ink">
            <option value="">{t("elections.anyState")}</option>
            {states.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        <Button type="submit">{t("elections.find")}</Button>
      </form>
      <SeatRows page={page} more={more} asked={asked.q || asked.state} onMore={() => { if (page && page !== "failed") void load(asked, page.items); }} />
    </>
  );
}
