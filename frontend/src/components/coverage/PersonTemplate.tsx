import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { copy } from "@shared/copy";
import type { PositionLayer } from "@/types/provenance";
import type { PersonTenure, PersonView } from "@/types/views/person";
import { PersonPhoto } from "@/components/ui/PersonPhoto";
import { page, title } from "@/components/ui/page";
import { t, type MessageKey } from "@/lib/i18n";
import { AffidavitCases } from "./AffidavitCases";
import { BetaBadge, StaleFlag } from "./badges";
import { candidateFields, electionName, FIGURES } from "./elections";
import { formatDate, formatRupees, ordinal, safeHref } from "./format";
import { ProvenanceLine } from "./ProvenanceLine";
import { FactFoot, item, link, list, RecordSection } from "./record";
import { ReportError } from "./ReportError";
import { factRef, type ReportField } from "./report-model";

type Section = "offices" | "lokSabhas" | "parties" | "candidates" | "affidavits" | "activity";

// One layout per Office rank, the same for every party (CV-NFR-1). A section without data says so; it is never left out.
const ELECTED: Section[] = ["offices", "lokSabhas", "parties", "candidates", "affidavits", "activity"];
const APPOINTED: Section[] = ["offices"];
const LAYOUT: Record<PositionLayer, Section[]> = { UNION: ELECTED, PARLIAMENT: ELECTED, STATE: ELECTED, DISTRICT: APPOINTED, LOCAL_BODY: ELECTED };

const HEADING: Record<Section, MessageKey> = {
  offices: "person.offices", lokSabhas: "person.lokSabhas", parties: "person.parties",
  candidates: "person.candidates", affidavits: "person.affidavits", activity: "person.activity",
};

const period = (from: string, approximate: boolean, to: string | null) =>
  `${formatDate(from)}${approximate ? ` (${copy.approximate})` : ""} – ${to ? formatDate(to) : t("person.present")}`;

const NOTE: Record<string, MessageKey> = {
  MINISTER: "person.activity.note.MINISTER", SPEAKER: "person.activity.note.SPEAKER",
  LEADER_OF_OPPOSITION: "person.activity.note.LEADER_OF_OPPOSITION", NOT_REPORTED: "person.activity.note.NOT_REPORTED",
};

// Report an error (Story 13.5): the fields of each Fact block, as P5 references.
const f = (entity: string, field: string, id: string, label: MessageKey): ReportField => ({ ref: factRef(entity, field, id), label: t(label) });
const tenureFields = (id: string) => [
  f("Tenure", "personId", id, "report.field.holder"), f("Tenure", "startDate", id, "report.field.startDate"),
  f("Tenure", "endDate", id, "report.field.endDate"), f("Tenure", "partyName", id, "report.field.party"), f("Tenure", "*", id, "report.field.other"),
];

const affidavitFields = (id: string) => [
  f("Affidavit", "totalAssets", id, "affidavit.assets"), f("Affidavit", "totalLiabilities", id, "affidavit.liabilities"),
  f("Affidavit", "education", id, "affidavit.education"), f("Affidavit", "caseCount", id, "affidavit.caseCount"), f("Affidavit", "*", id, "report.field.other"),
];
const orNa = (v: string | null) => <dd className={`m-0 min-w-0 break-words ${v === null ? "text-ink-muted" : ""}`}>{v ?? copy.notAvailable}</dd>;
const facts = "m-0 mt-1 grid grid-cols-[auto_1fr] gap-x-4 tabular-nums";

function content(section: Section, p: PersonView): ReactNode {
  if (section === "offices" && p.tenures.length) return (
    <ul className={list}>{p.tenures.map((x) => (
      <li key={x.id} className={item}>
        <p className="m-0 flex flex-wrap items-center gap-2 font-semibold"><Link prefetch={false} href={`/o/${x.positionId}`} className={link}>{x.title}</Link> <BetaBadge layer={x.layer} /><StaleFlag stale={x.stale} /></p>
        <p className="m-0">{period(x.startDate, x.startDateApproximate, x.endDate)}{x.party ? ` · ${x.party}` : ""}{x.termNo ? ` · ${t("person.term", { n: ordinal(x.termNo) })}` : ""}</p>
        {x.retiresOn && <p className="m-0 text-sm text-ink-muted">{t("person.retiresOn", { date: formatDate(x.retiresOn), age: x.retirementAge ?? 65 })}</p>}
        <FactFoot sources={[x.provenance]} fact={x.title} fields={tenureFields(x.id)} />
      </li>
    ))}</ul>
  );
  if (section === "lokSabhas" && p.lokSabhaTerms) return (
    <>
      <p className="m-0">{p.lokSabhaTerms.value.map(ordinal).join(", ")}</p>
      <FactFoot sources={[p.lokSabhaTerms.provenance]} fact={t("person.lokSabhas")} fields={[f("Person", "lokSabhaTerms", p.id, "report.field.lokSabhas")]} />
    </>
  );
  if (section === "parties" && p.partyHistory.length) return (
    <ul className={list}>{p.partyHistory.map((x) => (
      <li key={x.id} className={item}>
        <p className="m-0 font-semibold">{x.party}</p>
        <p className="m-0">{period(x.from, x.fromApproximate, x.to)}</p>
        {/* A spell joined from Tenures carries its first Tenure's id; one from the party table (no Fact entity) is reported on the Person. */}
        <FactFoot sources={x.sources.length ? x.sources : [null]} fact={x.party} fields={p.tenures.some((y) => y.id === x.id)
          ? [f("Tenure", "partyName", x.id, "report.field.party")] : [f("Person", "*", p.id, "report.field.party")]} />
      </li>
    ))}</ul>
  );
  if (section === "candidates") {
    if (!p.candidacies.length) return <p className="m-0 text-ink-muted">{t("person.candidates.none")}</p>;
    return (
      <ul className={list}>{p.candidacies.map((c) => (
        <li key={c.id} className={item}>
          <p className="m-0 font-semibold">{electionName(c.election)}, <Link prefetch={false} href={`/place/${c.constituency.code}`} className={link}>{c.constituency.name}</Link></p>
          <dl className={facts}>{FIGURES.map((x) => <Fragment key={x.id}><dt>{x.label}</dt>{orNa(x.text(c))}</Fragment>)}</dl>
          <FactFoot sources={[c.provenance]} fact={`${electionName(c.election)}, ${c.constituency.name}`} fields={candidateFields(c.id)} />
        </li>
      ))}</ul>
    );
  }
  if (section === "affidavits") {
    if (!p.candidacies.length) return <p className="m-0 text-ink-muted">{t("person.affidavits.none")}</p>;
    return (
      <ul className={list}>{p.candidacies.map(({ id, election, constituency, affidavit: a }) => (
        <li key={id} className={item}>
          <h3 className="m-0 text-base font-semibold">{electionName(election)}, {constituency.name}</h3>
          {!a ? <p className="m-0 text-ink-muted">{t("person.affidavits.missing")}</p> : (
            <>
              <dl className={facts}>
                <dt>{t("affidavit.assets")}</dt>{orNa(a.totalAssets === null ? null : formatRupees(a.totalAssets))}
                <dt>{t("affidavit.liabilities")}</dt>{orNa(a.totalLiabilities === null ? null : formatRupees(a.totalLiabilities))}
                <dt>{t("affidavit.education")}</dt>{orNa(a.education)}
              </dl>
              {a.filingUrl && <p className="m-0"><a href={safeHref(a.filingUrl)} className={link}>{t("ask.cases.source")}</a></p>}
              <FactFoot sources={[a.provenance]} fact={`${t("person.affidavits")}, ${electionName(election)}`} fields={affidavitFields(a.id)} />
              <h4 className="m-0 mt-2 text-base font-semibold">{t("affidavit.cases")}</h4>
              <AffidavitCases declared={a.declaredCases} year={election.year} filingUrl={a.filingUrl} />
            </>
          )}
        </li>
      ))}</ul>
    );
  }
  if (section === "activity") {
    if (!p.activity.length) {
      // Only the 18th Lok Sabha has a feed (PRS MP Track); anyone else's House publishes nothing we can read.
      const ls18 = p.tenures.some((x) => x.institution === "Lok Sabha" && (x.termNo === 18 || (x.termNo == null && x.endDate === null)));
      return <p className="m-0 text-ink-muted">{ls18 ? copy.notAvailable : copy.notPublished}</p>;
    }
    return (
      <ul className={list}>{p.activity.map((a) => (
        <li key={`${a.legislature}|${a.session}`} className={item}>
          <p className="m-0 font-semibold">
            {a.legislature.startsWith("LS-") ? t("person.activity.house", { n: ordinal(Number(a.legislature.slice(3))) }) : a.legislature}
            {a.periodFrom && a.periodTo ? `, ${t("person.activity.period", { from: formatDate(a.periodFrom), to: formatDate(a.periodTo) })}` : ""}
          </p>
          <dl className="m-0 mt-1 grid grid-cols-[auto_1fr] gap-x-4">
            {a.figures.map((f) => (
              <Fragment key={f.kind}>
                <dt>{t(`person.activity.${f.kind}`)}</dt>
                {/* A figure that is not reported shows why, never 0; one without a note was hidden: not available. */}
                <dd className={`m-0 ${f.value === null ? "text-ink-muted" : ""}`}>
                  {f.value === null ? (f.note ? t(NOTE[f.note] ?? "person.activity.note.NOT_REPORTED") : copy.notAvailable) : f.kind === "ATTENDANCE_PCT" ? `${f.value}%` : f.value}
                </dd>
              </Fragment>
            ))}
          </dl>
          <FactFoot sources={[a.provenance]} fact={t("person.activity")} fields={a.figures.map((x) => f("ActivityRecord", "value", x.id, `person.activity.${x.kind}`))} />
        </li>
      ))}</ul>
    );
  }
  return <p className="m-0 text-ink-muted">{copy.notAvailable}</p>;
}

/** The Offices held now, else the last one on record; their Sources stand with the Offices below. */
function InOffice({ tenures }: { tenures: PersonTenure[] }) {
  const now = tenures.filter((x) => !x.endDate), last = tenures[0];
  if (!last) return null;
  if (!now.length) return <p className="m-0 mt-4 max-w-[60ch] text-lg">{t("person.lastOffice")}: <strong className="font-semibold">{last.title}</strong>, {t("person.until", { date: formatDate(last.endDate!) })}</p>;
  return (
    <ul className={`${list} mt-4 max-w-[60ch] text-lg`}>
      {now.map((x) => (
        <li key={x.id}><strong className="font-semibold">{x.title}</strong>, {t("person.since", { date: formatDate(x.startDate) })}{x.startDateApproximate ? ` (${copy.approximate})` : ""} <StaleFlag stale={x.stale} /></li>
      ))}
    </ul>
  );
}

export function PersonTemplate({ person: p }: { person: PersonView }) {
  const sections = p.rank ? LAYOUT[p.rank] : ELECTED;
  return (
    <article className={page}>
      <header className="flex flex-col gap-6 sm:flex-row md:gap-8">
        <PersonPhoto name={p.name.value} photo={p.photo} size="lg" />
        <div className="min-w-0">
          <h1 className={`${title} break-words`}>{p.name.value}</h1>
          {p.aliases.map((a) => <p key={`${a.lang}:${a.name}`} lang={a.lang} className="m-0 mt-1 text-lg">{a.name}</p>)}
          <ProvenanceLine provenance={p.name.provenance} className="mt-1" />
          <InOffice tenures={p.tenures} />
          <p className="m-0 mt-3">{t("person.born")}: {p.dateOfBirth ? formatDate(p.dateOfBirth.value) : copy.notAvailable}</p>
          {p.dateOfBirth && <ProvenanceLine provenance={p.dateOfBirth.provenance} />}
          <ReportError fact={p.name.value} fields={[
            f("Person", "name", p.id, "report.field.name"), f("Person", "dateOfBirth", p.id, "report.field.dateOfBirth"),
            f("Person", "photoUrl", p.id, "report.field.photo"), f("Person", "*", p.id, "report.field.other"),
          ]} />
        </div>
      </header>
      {sections.map((s) => (
        <RecordSection key={s} id={`person-${s}`} heading={t(HEADING[s])}>{content(s, p)}</RecordSection>
      ))}
      <p className="m-0 mt-8 text-sm text-ink-muted">{t("person.order")}</p>
    </article>
  );
}
