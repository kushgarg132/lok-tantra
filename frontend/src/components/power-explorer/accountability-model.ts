import { caseDisclaimer, resultText } from "@/components/coverage/format";
import { t, type MessageKey } from "@/lib/i18n";
import type { PersonProfile } from "@/types/power-explorer";

export type AccountabilityData = PersonProfile["accountability"];

/** One line of a group: a figure (data register) and an optional plain-text note. */
export interface GroupRow { figure: string; text: string | null }

/** A group of the accountability block (Story 2.4). Every Person gets the same three, in this order. */
export interface AccountabilityGroup {
  id: "assets" | "cases" | "elections";
  heading: string;
  /** Headline figure line ("₹1,23,45,678" + "Affidavit 2024"); null when missing or for elections. */
  figure: GroupRow | null;
  /** Detail rows (case summaries, elections); [] when none. */
  rows: GroupRow[];
  /** "Source: … · Last updated …" when the group has data, else null. */
  footer: string | null;
  /** "Data not available from …." when the group has no data, else null. */
  missing: string | null;
}

const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

/** The exact declared figure in Indian grouping: 12345678 → "₹1,23,45,678". */
export const formatRupees = (n: number): string => rupees.format(n);

const footer = (source: string, date: string | null) =>
  date ? t("profile.accountabilityFooter", { source, date }) : t("profile.sourceOnly", { source });

function group(
  id: AccountabilityGroup["id"], heading: MessageKey, has: boolean, source: string, date: string | null,
  figure: GroupRow | null, rows: GroupRow[],
): AccountabilityGroup {
  // The only branch is presence of data: same fields, order and copy for every Person (NFR-6).
  return {
    id, heading: t(heading), figure: has ? figure : null, rows: has ? rows : [],
    footer: has ? footer(source, date) : null, missing: has ? null : t("profile.notAvailable", { source }),
  };
}

export function accountabilityGroups(d: AccountabilityData): AccountabilityGroup[] {
  const { assets: a, criminalCases: c } = d;
  return [
    group("assets", "profile.assets", a !== null, d.source, a?.fetchedAt ?? null,
      a && { figure: formatRupees(a.total), text: t("profile.affidavitYear", { year: a.affidavitYear }) }, []),
    group("cases", "profile.criminalCases", c !== null, d.source, c?.fetchedAt ?? null,
      c && { figure: String(c.count), text: t("profile.affidavitYear", { year: c.affidavitYear }) },
      (c?.cases ?? []).map((x) => ({ figure: "", text: `${x.summary}${t("profile.separator")}${caseDisclaimer(c!.affidavitYear)}` }))),
    group("elections", "profile.elections", d.elections.length > 0, d.electionsSource, d.electionsUpdatedAt, null,
      d.elections.map((e) => ({ figure: String(e.year), text: `${e.constituency}${t("profile.separator")}${resultText(e.result)}` }))),
  ];
}
