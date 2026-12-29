import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { SEATS_SOURCE } from "@/data/ls-history";
import type { ElectionsView, PartySeats } from "@/types/views/elections";
import { focusRing } from "@/components/ui/focus";
import { t, type MessageKey } from "@/lib/i18n";
import { longDate } from "@/lib/power/power-model";
import { ResultTable } from "./ResultTable";
import { SeatChart } from "./SeatChart";
import { SeatFinder } from "./SeatFinder";

/** As the 2024 report names them. */
const STATES = ["Andaman & Nicobar", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh", "Dadra Nagar Haveli & Daman Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu & Kashmir", "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal"];
const SECTIONS = ["seat", "states", "rajya-sabha", "earlier", "money"] as const;

const link = `text-accent underline underline-offset-4 ${focusRing}`;
const Source = ({ href, children }: { href: string; children?: ReactNode }) => (
  <p className="m-0 mt-4 text-sm text-ink-muted">{children} <a href={href} className={`inline-flex min-h-11 items-center ${link}`}>{t("elections.source")}</a></p>
);
const Section = ({ id, lead, children }: { id: (typeof SECTIONS)[number]; lead: string; children: ReactNode }) => (
  <section aria-labelledby={id} className="mt-16 md:mt-24">
    <h2 id={id} tabIndex={-1} className="m-0 scroll-mt-28 font-display text-2xl font-medium tracking-[-0.02em] md:text-3xl">{t(`elections.${id}` as MessageKey)}</h2>
    <p className="m-0 mt-2 max-w-[65ch]">{lead}</p>
    {children}
  </section>
);

const sum = (rows: PartySeats[]) => rows.reduce((n, r) => n + r.seats, 0);
const seatRows = (rows: PartySeats[]) => rows.map((r) => ({ name: r.name, value: r.seats, text: String(r.seats) }));
const seatsAre = (n: number, one: MessageKey, many: MessageKey) => (n > 0 ? ` ${t(n === 1 ? one : many, { n })}` : "");
const crore = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })} crore`;

export function Elections({ view }: { view: ElectionsView | null }) {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 font-body text-ink md:py-12">
      <h1 className="m-0 max-w-[18ch] text-balance font-display text-[34px] font-medium leading-[1.1] tracking-[-0.02em] md:text-5xl">{t("elections.title")}</h1>
      <p className="m-0 mt-3 max-w-[60ch] text-lg">{t("elections.lead")}</p>
      {view && (
        <nav aria-label={t("elections.onPage")}>
          <ul className="m-0 mt-3 flex list-none flex-wrap gap-x-6 p-0">
            {SECTIONS.map((id) => <li key={id}><a href={`#${id}`} className={`inline-flex min-h-11 items-center ${link}`}>{t(`elections.${id}` as MessageKey)}</a></li>)}
          </ul>
        </nav>
      )}

      {view ? (
        <section aria-label={t("elections.house")}>
          <SeatChart parties={view.ls.parties} />
          <Source href={view.ls.source.url}>{t("elections.lsNote")}</Source>
        </section>
      ) : <p role="alert" className="surface-solid m-0 mt-8 rounded-card px-4 py-3">{t("elections.failed")}</p>}

      <Section id="seat" lead={t("elections.seatLead")}><SeatFinder states={STATES} /></Section>

      {view && (
        <>
          <Section id="states" lead={t("elections.statesLead")}>
            {!view.assemblies.length && <p className="m-0 mt-4">{t("elections.statesNone")}</p>}
            <ul className="m-0 mt-5 list-none p-0">
              {view.assemblies.map((a) => (
                <li key={a.code} className="border-t border-line-soft">
                  <details className="group">
                    <summary className={`grid min-h-11 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 py-3 sm:grid-cols-[minmax(0,1fr)_4rem_minmax(0,1.6fr)_7rem] ${focusRing}`}>
                      <span className="flex items-center gap-2 font-semibold"><ChevronRight aria-hidden className="size-4 shrink-0 text-ink-muted transition-transform group-open:rotate-90 motion-reduce:transition-none" />{a.state}</span>
                      <span className="text-end tabular-nums text-ink-muted sm:text-start">{a.year}</span>
                      <span className="ps-6 leading-5 sm:ps-0">{a.parties[0]?.name}</span>
                      <span className="text-end tabular-nums">{a.parties[0] && t("elections.seatsOf", { n: a.parties[0].seats, total: a.total })}</span>
                    </summary>
                    <div className="max-w-2xl pb-6 pt-2">
                      <ResultTable caption={t("elections.assemblyCaption", { state: a.state, year: a.year })} name={t("elections.party")} value={t("elections.seats")} rows={seatRows(a.parties)} />
                      {sum(a.parties) < a.total && <p className="m-0 mt-3 text-sm">{t("elections.notInReport", { n: a.total - sum(a.parties), total: a.total })}</p>}
                      {a.source && <Source href={a.source} />}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          </Section>

          <Section id="rajya-sabha" lead={t("elections.rsLead", { total: view.rs.total })}>
            <div className="mt-5 max-w-3xl">
              <ResultTable caption={t("elections.rajya-sabha")} name={t("elections.party")} value={t("elections.seats")} rows={seatRows(view.rs.parties)} />
              <Source href="https://sansad.in/rs/members">
                {view.rs.asOf && t("elections.checked", { date: longDate(view.rs.asOf) })}
                {seatsAre(view.rs.vacant, "elections.vacantOne", "elections.vacant")}
                {seatsAre(view.rs.total - view.rs.vacant - sum(view.rs.parties), "elections.unlistedOne", "elections.unlisted")}
              </Source>
            </div>
          </Section>

          <Section id="earlier" lead={t("elections.earlierLead")}>
            <div className="mt-5 overflow-x-auto">
              <table className="w-full border-collapse tabular-nums">
                <caption className="sr-only">{t("elections.earlier")}</caption>
                <thead className="text-sm text-ink-muted"><tr>
                  <th scope="col" className="pb-2 text-start font-normal">{t("elections.year")}</th><th scope="col" className="pb-2 pe-6 text-end font-normal">{t("elections.seats")}</th>
                  <th scope="col" className="pb-2 pe-6 text-start font-normal">{t("elections.turnout")}</th><th scope="col" className="pb-2 text-start font-normal">{t("elections.largest")}</th>
                </tr></thead>
                <tbody>
                  {[...view.history].reverse().map((h) => (
                    <tr key={h.year} className="border-t border-line-soft">
                      <th scope="row" className="py-2.5 pe-4 text-start font-semibold">{h.year}</th>
                      <td className="py-2.5 pe-6 text-end">{h.seats}</td>
                      <td className="py-2.5 pe-6 sm:w-2/5"><span className="flex items-center gap-3"><span className="w-14 shrink-0">{h.turnout.toFixed(2)}%</span><span aria-hidden className="hidden h-2 flex-1 rounded-full bg-chip sm:block"><span className="block h-2 rounded-full bg-accent" style={{ width: `${h.turnout}%` }} /></span></span></td>
                      <td className="py-2.5 leading-5">{h.largest ? <><a href={h.largest.source} className={link}>{h.largest.party}</a>, {h.largest.seats}</> : <span className="text-ink-muted"><span aria-hidden>–</span><span className="sr-only">{t("elections.unchecked")}</span></span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Source href={view.history[0].source}>{t("elections.earlierNote")}</Source>
            <Source href={SEATS_SOURCE}>{t("elections.seatsSource")}</Source>
          </Section>

          <Section id="money" lead={t("elections.moneyLead", { from: longDate(view.bonds.from), to: longDate(view.bonds.to) })}>
            <div className="mt-6 grid gap-x-16 gap-y-10 lg:grid-cols-2">
              {([["elections.received", "elections.party", view.bonds.parties, view.bonds.encashedCrore], ["elections.bought", "elections.buyer", view.bonds.buyers, view.bonds.boughtCrore]] as const).map(([title, name, rows, total]) => (
                <div key={title}>
                  <h3 className="m-0 text-lg font-semibold">{t(title)}</h3>
                  <p className="m-0 mb-4 mt-1 text-ink-muted">{t("elections.inAll", { total: crore(total) })}</p>
                  <ResultTable caption={t(title)} name={t(name)} value={t("elections.amount")} rows={rows.map((r) => ({ name: r.name, value: r.crore, text: crore(r.crore) }))} />
                </div>
              ))}
            </div>
            <Source href={view.bonds.source}>{t("elections.moneyNote")}</Source>
          </Section>
        </>
      )}
    </div>
  );
}
