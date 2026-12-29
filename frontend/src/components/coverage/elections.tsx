import Link from "next/link";
import { copy } from "@shared/copy";
import type { CandidateFigures, CandidateList, ElectionRef } from "@/types/views/candidacy";
import { focusRing, labelCaps } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { asText, resultText } from "./format";
import { ProvenanceLine } from "./ProvenanceLine";
import { ReportError } from "./ReportError";
import { factRef, type ReportField } from "./report-model";

const NUMBER = new Intl.NumberFormat("en-IN");

/** "Assembly election 2022", "Lok Sabha bye-election 2025". */
export function electionName({ type, kind, year }: ElectionRef): string {
  const house = type === "assembly" ? t("election.assembly") : type === "lok_sabha" ? t("election.lokSabha") : asText(type);
  return t(kind === "bye" ? "election.bye" : "election.general", { house, year });
}

/** The figures of one candidacy, in one order on both pages; null shows as not available. */
export const FIGURES = [
  { id: "party", label: t("candidate.party"), text: (c: CandidateFigures) => c.party },
  { id: "votes", label: t("candidate.votes"), text: (c: CandidateFigures) => (c.votes === null ? null : NUMBER.format(c.votes)) },
  { id: "voteShare", label: t("candidate.voteShare"), text: (c: CandidateFigures) => (c.voteShare === null ? null : `${c.voteShare}%`) },
  { id: "result", label: t("candidate.result"), text: (c: CandidateFigures) => c.result && resultText(c.result) },
] as const;

export const candidateFields = (id: string): ReportField[] => [
  { ref: factRef("CandidateRecord", "partyName", id), label: t("candidate.party") }, { ref: factRef("CandidateRecord", "votes", id), label: t("candidate.votes") },
  { ref: factRef("CandidateRecord", "voteShare", id), label: t("candidate.voteShare") }, { ref: factRef("CandidateRecord", "result", id), label: t("candidate.result") },
  { ref: factRef("CandidateRecord", "*", id), label: t("report.field.other") },
];

/** The candidates of one election, by votes (Story 10.11). Below `md` each row is a stacked block, as in GroupTable. */
export function CandidateTable({ list }: { list: CandidateList }) {
  const name = electionName(list);
  const na = <span className="text-ink-muted">{copy.notAvailable}</span>;
  // One import gives every row the same Source and dates: said once, below. Otherwise each row has its own line.
  const oneSource = new Set(list.candidates.map((c) => JSON.stringify(c.provenance))).size === 1;
  return (
    <>
      <p className="m-0 mb-2 font-semibold">{name}</p>
      {!list.declared && <p className="m-0 mb-2">{t("candidate.notDeclared")}</p>}
      <table role="table" className="block w-full border-collapse text-left text-sm tabular-nums md:table">
        <caption className="sr-only">{t("candidate.caption", { election: name })}</caption>
        <thead role="rowgroup" className="sr-only md:not-sr-only md:table-header-group">
          <tr role="row">
            {[t("candidate.name"), ...FIGURES.map((x) => x.label), t("report.trigger")].map((label, i) => (
              <th key={label} role="columnheader" scope="col" className={`border-b border-line px-2 py-2 align-bottom text-ink-muted first:pl-0 ${labelCaps}`}>
                {i > FIGURES.length ? <span className="sr-only">{label}</span> : label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="block md:table-row-group">
          {list.candidates.map((c) => (
            <tr key={c.id} role="row" className="block max-md:surface-clear max-md:mb-3 max-md:rounded-card max-md:p-4 md:table-row md:border-b md:border-line-soft">
              <td role="cell" className="block py-0.5 align-top font-semibold md:table-cell md:py-2 md:pr-2">
                {c.person ? <Link prefetch={false} href={`/p/${c.person.slug}`} className={`text-accent underline underline-offset-4 ${focusRing}`}>{c.person.name}</Link> : na}
                {!oneSource && <ProvenanceLine provenance={c.provenance} className="font-normal" />}
              </td>
              {FIGURES.map((x) => (
                <td key={x.id} role="cell" className="block py-0.5 align-top md:table-cell md:px-2 md:py-2">
                  {/* The heading of a stacked cell; the column header already names it to a screen reader. */}
                  <span aria-hidden="true" className="mr-2 text-ink-muted md:hidden">{x.label}:</span>
                  {x.text(c) ?? na}
                </td>
              ))}
              <td role="cell" className="block align-top md:table-cell md:whitespace-nowrap"><ReportError fact={c.person?.name ?? name} fields={candidateFields(c.id)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {oneSource && <ProvenanceLine provenance={list.candidates[0].provenance} className="mt-2" />}
    </>
  );
}
