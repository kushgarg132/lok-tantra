import Link from "next/link";
import { copy } from "@shared/copy";
import type { OfficeHolder, OfficeView } from "@/types/views/office";
import { Chip } from "@/components/ui/Chip";
import { focusRing } from "@/components/ui/focus";
import { page, title } from "@/components/ui/page";
import { t, type MessageKey } from "@/lib/i18n";
import { BetaBadge, StaleFlag } from "./badges";
import { basisLabel, formatDate } from "./format";
import { ProvenanceLine } from "./ProvenanceLine";
import { item, link, list, muted, RecordSection } from "./record";

const period = (h: OfficeHolder) =>
  `${formatDate(h.startDate)}${h.startDateApproximate ? ` (${copy.approximate})` : ""} – ${h.endDate ? formatDate(h.endDate) : t("person.present")}`;

/** For each row, how many rows its Source line covers: a run of rows with the same Source and dates shows it once, on the last. */
function runs(past: OfficeHolder[]): number[] {
  const keys = past.map((h) => JSON.stringify(h.provenance));
  let n = 0;
  return keys.map((k, i) => { n++; if (k === keys[i + 1]) return 0; const covers = n; n = 0; return covers; });
}

/** An earlier holder: the dates lead, so the list reads as a timeline. */
function PastHolder({ h, covers }: { h: OfficeHolder; covers: number }) {
  return (
    <li className={`${item} grid gap-x-6 sm:grid-cols-[15rem_minmax(0,1fr)]`}>
      <p className="m-0 tabular-nums text-ink-muted">{period(h)}</p>
      <div>
        <p className="m-0"><Link prefetch={false} href={`/p/${h.person.slug}`} className={`font-semibold ${link}`}>{h.person.name}</Link>{h.party ? ` · ${h.party}` : ""}</p>
        {covers > 1 && <p className="m-0 mt-3 text-sm text-ink-muted">{t("office.sourceCovers", { n: covers })}</p>}
        {covers > 0 && <ProvenanceLine provenance={h.provenance} />}
      </div>
    </li>
  );
}

function Holder({ h }: { h: OfficeHolder }) {
  return (
    <li className={item}>
      <p className="m-0 flex flex-wrap items-center gap-2 text-lg font-semibold">
        <Link prefetch={false} href={`/p/${h.person.slug}`} className={link}>{h.person.name}</Link><StaleFlag stale={h.stale} />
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

/** One Office (Story 9.11): the same layout for every Office and party (CV-NFR-1); a section without data says so. */
export function OfficeTemplate({ office: o }: { office: OfficeView }) {
  const covers = runs(o.past);
  const currentHeading: MessageKey = o.multiHolder ? "office.currentMany" : "office.current";
  return (
    <article className={page}>
      <p className="m-0 text-ink-muted">
        {o.institution.name}
        {o.jurisdiction && <> · <Link prefetch={false} href={`/place/${o.jurisdiction.code}`} className={link}>{o.jurisdiction.name}</Link></>}
      </p>
      <h1 className={`mt-2 flex max-w-[24ch] flex-wrap items-center gap-2 ${title}`}>{o.title} <BetaBadge layer={o.layer} /></h1>
      <p className="m-0 mt-4">{t("office.citation")}: {o.citation ?? t("office.noCitation")}</p>
      {o.appointedBy && <p className="m-0">{t("profile.appointedBy")}: {o.appointedBy}</p>}
      {o.removableBy && <p className="m-0">{t("profile.removableBy")}: {o.removableBy}</p>}

      <RecordSection id="office-current" heading={t(currentHeading)}>
        <OfficeHolders holders={o.current} vacancy={o.vacancy} />
      </RecordSection>

      <RecordSection id="office-powers" heading={o.powersOf === "institution" ? t("office.powersOf", { institution: o.institution.name }) : t("office.powers")}>
        {o.powers.length ? (
          <ul className={list}>{o.powers.map((p) => (
            <li key={p.text} className={item}>
              <p className="m-0">{p.text}</p>
              {p.articles.length ? (
                <p className="m-0 mt-1 flex flex-wrap gap-1">{p.articles.map((a) => (
                  <Link prefetch={false} key={a} href={`/constitution?article=${encodeURIComponent(a)}`} className={`rounded-chip ${focusRing}`}>
                    <Chip className="text-accent">{t("profile.article", { a })}</Chip>
                  </Link>
                ))}</p>
              ) : <p className="m-0 text-sm text-ink-muted">{t("profile.powerSource", { label: basisLabel(p.basis) ?? "", source: p.source ?? "" })}</p>}
            </li>
          ))}</ul>
        ) : <p className={muted}>{t("profile.noPowers")}</p>}
      </RecordSection>

      <RecordSection id="office-past" heading={t("office.past")}>
        {o.past.length ? <ul className={list}>{o.past.map((h, i) => <PastHolder key={h.tenureId} h={h} covers={covers[i]} />)}</ul> : <p className={muted}>{t("office.noPast")}</p>}
        {o.pastTruncated && <p className={`${muted} mt-3 text-sm`}>{t("office.pastTruncated", { n: o.past.length })}</p>}
        <p className={`${muted} mt-3 text-sm`}>{o.historyFrom ? t("office.noRecordBefore", { year: o.historyFrom }) : t("office.historyUnknown")}</p>
      </RecordSection>
      <p className="m-0 mt-8 text-sm text-ink-muted">{t("office.order")}</p>
    </article>
  );
}
