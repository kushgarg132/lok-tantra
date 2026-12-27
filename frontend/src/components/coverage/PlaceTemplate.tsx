import Link from "next/link";
import { copy } from "@shared/copy";
import type { JurisdictionView, PlaceOffice, Seat } from "@/types/views/jurisdiction";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { focusRing, labelCaps } from "@/components/ui/focus";
import { SCRUB_START } from "@/components/power-explorer/scrub-model";
import { t, type MessageKey } from "@/lib/i18n";
import { todayInIndia } from "@shared/dates";
import { BetaBadge, StaleFlag } from "./badges";
import { CandidateTable } from "./elections";
import { formatDate } from "./format";
import { OfficeHolders } from "./OfficeTemplate";
import { ProvenanceLine } from "./ProvenanceLine";
import { ReportError } from "./ReportError";
import { factRef } from "./report-model";

const item = "border-t border-line-soft py-3 first:border-t-0 first:pt-0";
const link = `underline ${focusRing}`;
/** A place link keeps the date being looked at (D30). */
const placeHref = (code: string, on?: string) => `/place/${code}${on ? `?on=${on}` : ""}`;
const reserved = (r: string | null) => (r && r !== "GEN" ? t("place.reserved", { r: r === "BL" || r === "SANGHA" ? t(`place.reserved.${r}`) : r }) : null);

// Report an error (Story 13.5): a held seat on its holder's Tenure; a vacant or unknown one on the seat (Position) itself.
function seatFields(seat: Seat) {
  if (seat.state !== "held") return [{ ref: factRef("Position", "*", seat.id), label: t("report.field.seat") }];
  const id = seat.holder.tenureId;
  return [
    { ref: factRef("Tenure", "personId", id), label: t("report.field.seat") },
    { ref: factRef("Tenure", "partyName", id), label: t("report.field.party") },
    { ref: factRef("Tenure", "startDate", id), label: t("report.field.startDate") },
  ];
}

function SeatRow({ seat, place, placeName, on }: { seat: Seat; place: boolean; placeName: string; on?: string }) {
  const c = seat.constituency;
  return (
    <li className={item}>
      {place && c && (
        <p className="m-0 text-sm text-ink-muted">
          <Link href={placeHref(c.code, on)} className={link}>{c.name}</Link>{reserved(c.reservation) ? ` · ${reserved(c.reservation)}` : ""}
        </p>
      )}
      {seat.state === "held" ? (
        <>
          <p className="m-0 flex flex-wrap items-center gap-2 font-semibold">
            <Link href={`/p/${seat.holder.person.slug}`} className={link}>{seat.holder.person.name}</Link><StaleFlag stale={seat.holder.stale} />
          </p>
          <p className="m-0">{seat.holder.party ? `${seat.holder.party} · ` : ""}{t("place.since", { date: formatDate(seat.holder.since) })}{seat.holder.sinceApproximate ? ` (${copy.approximate})` : ""}</p>
          <ProvenanceLine provenance={seat.holder.provenance} />
        </>
      ) : seat.state === "vacant" ? (
        <>
          <p className="m-0 flex flex-wrap items-center gap-2 font-semibold">{t("place.vacantSince", { date: formatDate(seat.since) })}<StaleFlag stale={seat.stale} /></p>
          <ProvenanceLine provenance={seat.provenance} />
        </>
      ) : (
        <p className="m-0 text-ink-muted">{copy.notAvailable}</p>
      )}
      <ReportError fact={seat.state === "held" ? seat.holder.person.name : c?.name ?? placeName} fields={seatFields(seat)} />
    </li>
  );
}

function Section({ id, heading, children }: { id: string; heading: MessageKey; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`place-${id}`} className="mt-8 border-t border-line pt-3">
      <h2 id={`place-${id}`} className={`m-0 mb-3 text-ink-muted ${labelCaps}`}>{t(heading)}</h2>
      {children}
    </section>
  );
}

// Seats are seeded from the Constitution (Story 8.3), so an empty list means the place has none (a UT without Rajya Sabha seats).
const seatList = (seats: Seat[], place: boolean, placeName: string, on?: string) =>
  seats.length ? <ul className="m-0 list-none p-0">{seats.map((s) => <SeatRow key={s.id} seat={s} place={place} placeName={placeName} on={on} />)}</ul> : <p className="m-0 text-ink-muted">{t("place.noSeats")}</p>;

/** Offices of a State or a District, each with its holders, a Vacancy or "not available". */
const officeList = (offices: PlaceOffice[], district = false) => (
  <ul className="m-0 list-none p-0">
    {offices.map((o) => (
      <li key={o.id} className={item}>
        <h3 className="m-0 mb-1 flex flex-wrap items-center gap-2 text-sm font-normal text-ink-muted"><Link href={`/o/${o.id}`} className={link}>{o.title}</Link>{district && <BetaBadge layer="DISTRICT" />}</h3>
        <OfficeHolders holders={o.holders} vacancy={o.vacancy} />
      </li>
    ))}
  </ul>
);

const INDIA_GROUPS = [
  ["council", "IN", "group.council"], ["mps", "lok-sabha", "group.lokSabha"], ["mps", "rajya-sabha", "group.rajyaSabha"],
  ["offices", "chief-minister", "group.chiefMinisters"], ["offices", "governor", "group.governors"],
] as const;

/** Pick a past date (Story 9.12): a plain GET form, so it works without scripts and the link can be shared. */
function DatePicker({ code, on, badDate }: { code: string; on?: string; badDate?: boolean }) {
  const today = todayInIndia();
  return (
    <form method="get" action={`/place/${code}`} className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-3">
      {badDate && <p role="alert" className="m-0 w-full font-semibold">{t("place.badDate")}</p>}
      <div className="w-full sm:w-52"><Input label={t("place.dateLabel")} type="date" name="on" required className="dark:[color-scheme:dark]" min={SCRUB_START} max={today} defaultValue={on ?? today} /></div>
      <Button type="submit" variant="secondary">{t("place.showDate")}</Button>
      {on && <Button href={`/place/${code}`} variant="ghost">{t("explorer.returnToday")}</Button>}
      {on && <p className="m-0 w-full font-semibold">{t("place.asOf", { date: formatDate(on) })}</p>}
    </form>
  );
}

/**
 * A State's leadership (Story 9.12) and a Jurisdiction's Members of Parliament (Story 8.15), today or on the past date
 * `on`: the same layout for every State and party (CV-NFR-1). A District (Story 11.6): its officers, MLAs, MPs and State government.
 */
export function PlaceTemplate({ place: p, on, badDate }: { place: JurisdictionView; on?: string; badDate?: boolean }) {
  const seatOnly = p.kind === "PC" || p.kind === "AC"; // a constituency has one seat and no tables
  const isDistrict = p.kind === "DISTRICT", districts = p.kind === "STATE" ? p.children.filter((c) => c.kind === "DISTRICT") : [];
  // Its constituencies come from a file (Story 11.2): none listed means none on record, not that there are none.
  const districtSeats = (seats: Seat[]) => (seats.length ? seatList(seats, true, p.name, on) : <p className="m-0 text-ink-muted">{copy.notAvailable}</p>);
  return (
    <article className="mx-auto max-w-3xl px-4 py-8 font-body text-ink md:py-12">
      {p.parent && <p className="m-0 text-sm text-ink-muted"><Link href={placeHref(p.parent.code, on)} className={link}>{p.parent.name}</Link>{isDistrict && ` · ${t("search.kind.DISTRICT")}`}</p>}
      <h1 className="m-0 font-display text-3xl font-semibold md:text-4xl">{p.name}</h1>
      {reserved(p.reservation) && <p className="m-0 mt-1">{reserved(p.reservation)}</p>}
      <DatePicker key={on ?? "today"} code={p.code} on={on} badDate={badDate} />
      {/* The tables show today only (Story 12.8). */}
      {!on && !seatOnly && !isDistrict && (
        <p className="m-0 mt-4 flex flex-wrap gap-x-4 gap-y-2">
          {t("group.asTable")}
          {(p.kind === "INDIA" ? INDIA_GROUPS : [...(p.leadership.some((o) => o.role === "chief-minister") ? [["council", p.code, "group.council"] as const] : []), ["mps", p.code, "group.mps"] as const])
            .map(([kind, id, label]) => <Link key={kind + id} href={`/groups/${kind}/${id}`} className={link}>{t(label)}</Link>)}
        </p>
      )}
      {p.leadership.length > 0 && (
        <Section id="leadership" heading={isDistrict ? "place.districtOfficers" : "place.leadership"}>{officeList(p.leadership, isDistrict)}</Section>
      )}
      {isDistrict && (
        <>
          <Section id="assembly" heading="place.assembly">{districtSeats(p.assembly)}</Section>
          <Section id="lok-sabha" heading="place.lokSabha">{districtSeats(p.lokSabha)}</Section>
          {p.constituenciesProvenance && (
            <div className="mt-4 text-sm"><p className="m-0">{t("place.constituencies")}</p><ProvenanceLine provenance={p.constituenciesProvenance} /></div>
          )}
          {p.parent && (
            <Section id="government" heading="place.government">
              {officeList(p.government)}
              <p className="m-0 mt-3"><Link href={placeHref(p.parent.code, on)} className={link}>{t("place.wholeGovernment", { name: p.parent.name })}</Link></p>
            </Section>
          )}
        </>
      )}
      {p.kind === "INDIA" && (
        <Section id="states" heading="place.states">
          <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
            {p.children.map((c) => <li key={c.code}><Link href={placeHref(c.code, on)} className={link}>{c.name}</Link></li>)}
          </ul>
        </Section>
      )}
      {p.kind === "AC" && <Section id="assembly" heading="place.assembly">{seatList(p.assembly, false, p.name, on)}</Section>}
      {p.kind === "AC" && (
        <Section id="candidates" heading="place.candidates">
          {p.candidates ? <CandidateTable list={p.candidates} /> : <p className="m-0 text-ink-muted">{t("place.candidates.none")}</p>}
        </Section>
      )}
      {p.kind !== "INDIA" && p.kind !== "AC" && !isDistrict && <Section id="lok-sabha" heading="place.lokSabha">{seatList(p.lokSabha, p.kind !== "PC", p.name, on)}</Section>}
      {!seatOnly && !isDistrict && <Section id="rajya-sabha" heading={p.kind === "INDIA" ? "place.nominated" : "place.rajyaSabha"}>{seatList(p.rajyaSabha, false, p.name)}</Section>}
      {districts.length > 0 && (
        <Section id="districts" heading="place.districts">
          <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
            {districts.map((c) => <li key={c.code}><Link href={placeHref(c.code, on)} className={link}>{c.name}</Link></li>)}
          </ul>
        </Section>
      )}
    </article>
  );
}
