import Link from "next/link";
import { copy } from "@shared/copy";
import type { OfficeHolder, OfficeView } from "@/types/views/office";
import { Chip } from "@/components/ui/Chip";
import { focusRing, labelCaps } from "@/components/ui/focus";
import { basisLabel } from "@/components/power-explorer/profile-model";
import { t, type MessageKey } from "@/lib/i18n";
import { BetaBadge, StaleFlag } from "./badges";
import { formatDate } from "./format";
import { ProvenanceLine } from "./ProvenanceLine";

const item = "border-t border-line-soft py-3 first:border-t-0 first:pt-0";
const list = "m-0 list-none p-0";
const link = `underline ${focusRing}`;
const muted = "m-0 text-ink-muted";

const period = (h: OfficeHolder) =>
  `${formatDate(h.startDate)}${h.startDateApproximate ? ` (${copy.approximate})` : ""} – ${h.endDate ? formatDate(h.endDate) : t("person.present")}`;

function Holder({ h }: { h: OfficeHolder }) {
  return (
    <li className={item}>
      <p className="m-0 flex flex-wrap items-center gap-2 font-semibold">
        <Link href={`/p/${h.person.slug}`} className={link}>{h.person.name}</Link><StaleFlag stale={h.stale} />
      </p>
      <p className="m-0">{period(h)}{h.party ? ` · ${h.party}` : ""}</p>
      {h.portfolios.length > 0 && <p className="m-0">{t("office.portfolios")}: {h.portfolios.join(", ")}</p>}
      <ProvenanceLine provenance={h.provenance} />
    </li>
  );
}

/** Who holds an Office: its holders, else an open Vacancy, else "not available" (never a guess). Also on the place page. */
export function OfficeHolders({ holders, vacancy }: { holders: OfficeHolder[]; vacancy: OfficeView["vacancy"] }) {
  if (holders.length) return <ul className={list}>{holders.map((h) => <Holder key={h.tenureId} h={h} />)}</ul>;
  if (!vacancy) return <p className={muted}>{copy.notAvailable}</p>;
  return (
    <>
      <p className="m-0 flex flex-wrap items-center gap-2 font-semibold">{t("office.vacantSince", { date: formatDate(vacancy.since) })}<StaleFlag stale={vacancy.stale} /></p>
      <ProvenanceLine provenance={vacancy.provenance} />
    </>
  );
}

function Section({ id, heading, children }: { id: string; heading: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`office-${id}`} className="mt-8 border-t border-line pt-3">
      <h2 id={`office-${id}`} className={`m-0 mb-3 text-ink-muted ${labelCaps}`}>{heading}</h2>
      {children}
    </section>
  );
}

/** One Office (Story 9.11): the same layout for every Office and party (CV-NFR-1); a section without data says so. */
export function OfficeTemplate({ office: o }: { office: OfficeView }) {
  const currentHeading: MessageKey = o.multiHolder ? "office.currentMany" : "office.current";
  return (
    <article className="mx-auto max-w-3xl px-4 py-8 font-body text-ink md:py-12">
      <p className="m-0 text-sm text-ink-muted">
        {o.institution.name}
        {o.jurisdiction && <> · <Link href={`/place/${o.jurisdiction.code}`} className={link}>{o.jurisdiction.name}</Link></>}
      </p>
      <h1 className="m-0 flex flex-wrap items-center gap-2 font-display text-3xl font-semibold md:text-4xl">{o.title} <BetaBadge layer={o.layer} /></h1>
      <p className="m-0 mt-2">{t("office.citation")}: {o.citation ?? t("office.noCitation")}</p>
      {o.appointedBy && <p className="m-0">{t("profile.appointedBy")}: {o.appointedBy}</p>}
      {o.removableBy && <p className="m-0">{t("profile.removableBy")}: {o.removableBy}</p>}

      <Section id="current" heading={t(currentHeading)}>
        <OfficeHolders holders={o.current} vacancy={o.vacancy} />
      </Section>

      <Section id="powers" heading={o.powersOf === "institution" ? t("office.powersOf", { institution: o.institution.name }) : t("office.powers")}>
        {o.powers.length ? (
          <ul className={list}>{o.powers.map((p) => (
            <li key={p.text} className={item}>
              <p className="m-0">{p.text}</p>
              {p.articles.length ? (
                <p className="m-0 mt-1 flex flex-wrap gap-1">{p.articles.map((a) => (
                  <Link key={a} href={`/constitution?article=${encodeURIComponent(a)}`} className={`rounded-chip ${focusRing}`}>
                    <Chip className="text-accent">{t("profile.article", { a })}</Chip>
                  </Link>
                ))}</p>
              ) : <p className="m-0 text-sm text-ink-muted">{t("profile.powerSource", { label: basisLabel(p.basis) ?? "", source: p.source ?? "" })}</p>}
            </li>
          ))}</ul>
        ) : <p className={muted}>{t("profile.noPowers")}</p>}
      </Section>

      <Section id="past" heading={t("office.past")}>
        {o.past.length ? <ul className={list}>{o.past.map((h) => <Holder key={h.tenureId} h={h} />)}</ul> : <p className={muted}>{t("office.noPast")}</p>}
        {o.pastTruncated && <p className={`${muted} mt-3 text-sm`}>{t("office.pastTruncated", { n: o.past.length })}</p>}
        <p className={`${muted} mt-3 text-sm`}>{o.historyFrom ? t("office.noRecordBefore", { year: o.historyFrom }) : t("office.historyUnknown")}</p>
      </Section>
      <p className="m-0 mt-8 text-sm text-ink-muted">{t("office.order")}</p>
    </article>
  );
}
