"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { useState, type ReactNode } from "react";
import { OFFICE_CARDS, type OfficeId } from "@/data/office-cards";
import { OFFICE_FACTS, type OfficeLink, type Source, type SourcedText } from "@/data/office-links";
import type { PowerOffice, PowerTerm } from "@/types/views/power";
import { CONSTITUTION_FROM, holderAt, linkGroups, longDate, rulesApply } from "@/lib/power/power-model";
import { factRef } from "@/components/coverage/report-model";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { holderText } from "./OfficeCardButton";

const ReportError = dynamic(() => import("@/components/coverage/ReportError").then((m) => m.ReportError));

const FEW = 3;
const chip = `inline-flex min-h-11 items-center text-sm text-accent underline underline-offset-4 ${focusRing}`;
const articleHref = (n: string) => `/constitution?article=${encodeURIComponent(n)}`;

/** Our own page when it shows the quote, else the official text. */
const SourceChip = ({ s }: { s: Source }) =>
  s.article ? <a href={articleHref(s.article)} title={s.quote} className={chip}>{s.label}</a>
    : <a href={s.url} title={s.quote} target="_blank" rel="noreferrer" className={chip}>{s.label}</a>;

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mt-4 border-t border-line pt-3">
    <h3 className="m-0 text-base font-semibold">{title}</h3>
    {children}
  </section>
);

const Sourced = ({ title, fact }: { title: string; fact: SourcedText }) => (
  <Section title={title}>
    <p className="m-0 mt-1 text-ink-muted">{fact.text}</p>
    <p className="m-0 flex flex-wrap gap-x-4">{fact.sources.map((s) => <SourceChip key={s.label} s={s} />)}</p>
  </Section>
);

type Row = { others: OfficeId[]; label: string; link: OfficeLink };
/** The two Houses elect together under one Article: one line, not the same line twice. */
const merged = (rows: ReturnType<typeof linkGroups>["job"]): Row[] => rows.reduce<Row[]>((out, { other, label, link }) => {
  const same = out.find((r) => r.label === label && r.link.source === link.source && r.link.note === link.note);
  if (same) same.others.push(other);
  else out.push({ others: [other], label, link });
  return out;
}, []);

const startOf = (x: PowerTerm) => (x.startDateApproximate ? t("power.panel.about", { year: x.startDate.slice(0, 4) }) : longDate(x.startDate));

interface Props { id: OfficeId; office: PowerOffice | undefined; date: string; today: string; loaded: boolean; onSelect: (id: OfficeId) => void }

export function OfficePanel({ id, office, date, today, loaded, onSelect }: Props) {
  const [all, setAll] = useState(false);
  const card = OFFICE_CARDS.find((c) => c.id === id)!;
  const holder = loaded ? holderAt(id, office, date, today) : null;
  const term = holder?.kind === "held" ? holder.term : null;
  const groups = linkGroups(id, date);
  const rules = rulesApply(id, date);
  const powers = office?.powers ?? [];
  // The office's own record: the third id is its Position, the second its Institution.
  const place = office?.focusIds[2] ? factRef("Position", "title", office.focusIds[2]) : office?.focusIds[1] ? factRef("Institution", "name", office.focusIds[1]) : null;
  const fields = [
    ...(term ? [{ ref: factRef("Tenure", "personId", term.id), label: t("power.panel.holder") }, { ref: factRef("Tenure", "startDate", term.id), label: t("power.panel.start") }] : []),
    ...(place ? [{ ref: place, label: t("power.panel.office") }] : []),
  ];

  return (
    <>
      <h2 className="m-0 pr-10 font-display text-2xl font-medium leading-tight tracking-[-0.02em]">{card.name}</h2>
      <div className="mt-2 flex items-start gap-3">
        {term?.photoUrl && <Image key={term.id} src={term.photoUrl} alt="" width={56} height={56} className="h-14 w-14 shrink-0 rounded-xl object-cover" onError={(e) => { e.currentTarget.hidden = true; }} />}
        <div>
          <p className="m-0">{holderText(card, holder)}{term?.party && ` (${term.party})`}</p>
          {term && (
            <p className="m-0 text-sm text-ink-muted">
              {term.endDate ? t("power.panel.fromTo", { from: startOf(term), to: longDate(term.endDate) }) : t("power.panel.since", { date: startOf(term) })}
            </p>
          )}
          {term?.sourceUrl && <a href={term.sourceUrl} target="_blank" rel="noreferrer" className={chip}>{t("power.panel.source")}</a>}
        </div>
      </div>
      {(["job", "answers", "acts"] as const).map((g) => groups[g].length > 0 && (
        <Section key={g} title={t(`power.panel.${g}`)}>
          <ul className="m-0 list-none p-0">
            {merged(groups[g]).map(({ others, label, link }) => (
              <li key={`${others[0]} ${label}`} className="mt-1">
                <p className="m-0 flex flex-wrap items-center gap-x-2">
                  <span className="text-ink-muted">{label}</span>
                  {others.map((other) => (
                    <button key={other} type="button" onClick={() => onSelect(other)} className={`min-h-11 cursor-pointer text-start font-semibold text-accent underline underline-offset-4 ${focusRing}`}>
                      {OFFICE_CARDS.find((c) => c.id === other)!.name}
                    </button>
                  ))}
                  {[link.source, ...(link.also ?? [])].map((s) => <SourceChip key={s.label} s={s} />)}
                </p>
                {link.note && <p className="m-0 text-sm text-ink-muted">{link.note}</p>}
              </li>
            ))}
          </ul>
        </Section>
      ))}
      {rules && <Sourced title={t("power.panel.removal")} fact={OFFICE_FACTS[id].removal} />}
      {rules && <Sourced title={t("power.panel.term")} fact={OFFICE_FACTS[id].term} />}
      {date < CONSTITUTION_FROM && <p className="m-0 mt-4 border-t border-line pt-3 text-ink-muted">{t("power.panel.beforeConstitution")}</p>}
      {rules && powers.length > 0 && (
        <Section title={t("power.panel.powers")}>
          <ul className="m-0 mt-1 list-none p-0">
            {(all ? powers : powers.slice(0, FEW)).map((p) => (
              <li key={p.text} className="mt-2 text-ink-muted">
                {p.text}{" "}
                {p.articles.map((n) => <a key={n} href={articleHref(n)} className={`${chip} me-3`}>Article {n}</a>)}
                {p.source && <span className="text-sm">({p.source})</span>}
              </li>
            ))}
          </ul>
          {powers.length > FEW && !all && (
            <button type="button" onClick={() => setAll(true)} className={`min-h-11 cursor-pointer font-semibold text-accent underline underline-offset-4 ${focusRing}`}>{t("power.panel.showAll", { count: powers.length })}</button>
          )}
        </Section>
      )}
      {fields.length > 0 && <div className="mt-4 border-t border-line pt-2"><ReportError key={term?.id ?? id} fact={card.name} fields={fields} /></div>}
    </>
  );
}
