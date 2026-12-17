import Link from "next/link";
import { copy } from "@shared/copy";
import type { JurisdictionView, Seat } from "@/types/views/jurisdiction";
import { focusRing, labelCaps } from "@/components/ui/focus";
import { t, type MessageKey } from "@/lib/i18n";
import { StaleFlag } from "./badges";
import { formatDate } from "./format";
import { ProvenanceLine } from "./ProvenanceLine";

const item = "border-t border-line-soft py-3 first:border-t-0 first:pt-0";
const link = `underline ${focusRing}`;
const reserved = (r: string | null) => (r && r !== "GEN" ? t("place.reserved", { r }) : null);

function SeatRow({ seat, place }: { seat: Seat; place: boolean }) {
  const c = seat.constituency;
  return (
    <li className={item}>
      {place && c && (
        <p className="m-0 text-sm text-ink-muted">
          <Link href={`/place/${c.code}`} className={link}>{c.name}</Link>{reserved(c.reservation) ? ` · ${reserved(c.reservation)}` : ""}
        </p>
      )}
      {seat.state === "held" ? (
        <>
          <p className="m-0 flex flex-wrap items-center gap-2 font-semibold">
            <Link href={`/p/${seat.holder.person.slug}`} className={link}>{seat.holder.person.name}</Link><StaleFlag stale={seat.holder.stale} />
          </p>
          <p className="m-0">{seat.holder.party ? `${seat.holder.party} · ` : ""}{t("place.since", { date: formatDate(seat.holder.since) })}</p>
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
const seatList = (seats: Seat[], place: boolean) =>
  seats.length ? <ul className="m-0 list-none p-0">{seats.map((s) => <SeatRow key={s.id} seat={s} place={place} />)}</ul> : <p className="m-0 text-ink-muted">{t("place.noSeats")}</p>;

/** A Jurisdiction's Members of Parliament (Story 8.15): the same layout for every State and party (CV-NFR-1). */
export function PlaceTemplate({ place: p }: { place: JurisdictionView }) {
  return (
    <article className="mx-auto max-w-3xl px-4 py-8 font-body text-ink md:py-12">
      {p.parent && <p className="m-0 text-sm text-ink-muted"><Link href={`/place/${p.parent.code}`} className={link}>{p.parent.name}</Link></p>}
      <h1 className="m-0 font-display text-3xl font-semibold md:text-4xl">{p.name}</h1>
      {reserved(p.reservation) && <p className="m-0 mt-1">{reserved(p.reservation)}</p>}
      {p.kind === "INDIA" && (
        <Section id="states" heading="place.states">
          <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
            {p.children.map((c) => <li key={c.code}><Link href={`/place/${c.code}`} className={link}>{c.name}</Link></li>)}
          </ul>
        </Section>
      )}
      {p.kind !== "INDIA" && <Section id="lok-sabha" heading="place.lokSabha">{seatList(p.lokSabha, p.kind !== "PC")}</Section>}
      {p.kind !== "PC" && <Section id="rajya-sabha" heading={p.kind === "INDIA" ? "place.nominated" : "place.rajyaSabha"}>{seatList(p.rajyaSabha, false)}</Section>}
    </article>
  );
}
