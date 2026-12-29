import { OFFICE_CARDS, OFFICE_SHORT, officeByTitle, type OfficeCard, type OfficeId } from "@/data/office-cards";
import { OFFICE_FACTS, OFFICE_LINKS, type LinkKind, type OfficeLink } from "@/data/office-links";
import { resolveOfficeState } from "@/data/tenure-rules";
import { isRealIsoDate } from "@shared/dates";
import type { PowerOffice, PowerTerm, PowerView } from "@/types/views/power";

// The Power board's logic, with no React and no requests (redesign phase 3). Dates are YYYY-MM-DD, so they compare as text.

export type Holder = { kind: "held"; term: PowerTerm } | { kind: "vacant"; since: string } | { kind: "no-record" } | { kind: "not-yet"; from: string };

/** Who holds the office on `date`. A gap in our data is "no-record"; only an open Vacancy, today, is "vacant". */
export function holderAt(id: OfficeId, office: PowerOffice | undefined, date: string, today: string): Holder {
  const from = OFFICE_FACTS[id].existsFrom.date;
  if (date < from) return { kind: "not-yet", from };
  const terms = (office?.terms ?? []).map((term) => ({ term, positionId: id, startDate: new Date(term.startDate), endDate: term.endDate ? new Date(term.endDate) : null }));
  const { tenure } = resolveOfficeState(terms, id, new Date(date));
  if (tenure) return { kind: "held", term: tenure.term };
  return office?.vacantSince && date === today ? { kind: "vacant", since: office.vacantSince } : { kind: "no-record" };
}

export interface BoardLink { other: OfficeId; direction: "out" | "in"; labels: string[]; links: OfficeLink[] }

// `acts`: which end of the link has the power, and so gets the "out" colour.
const KINDS: Record<LinkKind, { from: string; to: string; acts: "from" | "to" }> = {
  appoints: { from: "Appoints", to: "Appointed by", acts: "from" },
  elects: { from: "Helps elect", to: "Elected by", acts: "from" }, // only the two Houses elect here, each as one part of the voters
  chairs: { from: "Chairs", to: "Chaired by", acts: "from" },
  "answers-to": { from: "Answers to", to: "Holds to account", acts: "to" },
  "reports-to": { from: "Reports to", to: "Gets reports from", acts: "to" },
};

/** The Constitution's own first day: no Article made a link, a removal or a term before it. */
export const CONSTITUTION_FROM = "1950-01-26";
export const rulesApply = (id: OfficeId, date: string) => date >= CONSTITUTION_FROM && date >= OFFICE_FACTS[id].existsFrom.date;

type Group = "job" | "answers" | "acts";
/** The parts of an office's panel: how the holder gets the job, who they answer to, what they do to others. */
export function linkGroups(id: OfficeId, date: string): Record<Group, { other: OfficeId; label: string; link: OfficeLink }[]> {
  const groups: ReturnType<typeof linkGroups> = { job: [], answers: [], acts: [] };
  for (const { other, links } of linksOf(id, date)) for (const link of links) {
    const end = link.from === id ? "from" : "to";
    const group = KINDS[link.kind].acts === end ? "acts" : link.kind === "appoints" || link.kind === "elects" ? "job" : "answers";
    groups[group].push({ other, label: KINDS[link.kind][end], link });
  }
  return groups;
}

/** One entry per linked office, in the order of the links file; the first link gives the direction. */
export function linksOf(id: OfficeId, date: string): BoardLink[] {
  const byOffice = new Map<OfficeId, BoardLink>();
  if (!rulesApply(id, date)) return [];
  for (const l of OFFICE_LINKS) {
    if ((l.from !== id && l.to !== id) || (l.start && date < l.start) || (l.end && date > l.end)) continue;
    const end = l.from === id ? "from" : "to";
    const other = end === "from" ? l.to : l.from;
    if (!rulesApply(other, date)) continue;
    const entry = byOffice.get(other) ?? { other, direction: KINDS[l.kind].acts === end ? "out" as const : "in" as const, labels: [], links: [] };
    entry.links.push(l);
    if (!entry.labels.includes(KINDS[l.kind][end])) entry.labels.push(KINDS[l.kind][end]);
    byOffice.set(other, entry);
  }
  return Array.from(byOffice.values());
}

/** `about`: what to show in place of the day, for an event our record dates only to a year. */
export interface Stop { date: string; label: string; detail: string | null; about?: string }

/** Every dated event and change of holder up to today, one per date; the last is today. */
export function stops(view: PowerView, today: string): Stop[] {
  const byDate = new Map<string, Stop>();
  for (const card of OFFICE_CARDS) {
    if (officeByTitle(card.holderTitle) !== card.id) continue; // the Prime Minister once, not again for the Council
    const terms = view.offices.find((o) => o.id === card.id)?.terms ?? [];
    terms.forEach((t, i) => {
      if (t.startDateApproximate || terms[i - 1]?.name === t.name) return; // no exact day, or the same person goes on
      const label = `${t.name} becomes ${card.holderTitle.replace(/ (of|for) India$/, "")}`;
      const from = OFFICE_FACTS[card.id].existsFrom.date;
      const date = t.startDate < from ? from : t.startDate;
      const had = byDate.get(date);
      byDate.set(date, { date, label: had ? `${had.label}; ${label}` : label, detail: null });
    });
  }
  for (const e of view.events) byDate.set(e.date, { date: e.date, label: e.title, detail: e.description, ...(!/^\d{1,2} /.test(e.displayDate) && { about: e.displayDate }) });
  const now = byDate.get(today);
  byDate.set(today, { date: today, label: "Today", detail: now?.label ?? null });
  return Array.from(byDate.values()).filter((s) => s.date <= today).sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** The last stop on or before the date; the first stop for an earlier date. */
export const stopIndexAt = (list: Stop[], date: string): number => Math.max(0, list.findLastIndex((s) => s.date <= date));

export interface PowerParams { office: OfficeId | null; on: string | null; notice: "unknown-office" | "bad-date" | null }
type Param = string | string[] | undefined;
const first = (p: Param) => (Array.isArray(p) ? p[0] : p) || null;

/** `focus` is the old Power Explorer's parameter: a slug or a database id. */
export function parseParams(p: { office?: Param; focus?: Param; on?: Param }, view: PowerView, today: string): PowerParams {
  const asked = first(p.office) ?? first(p.focus);
  const office = asked === null ? null
    : OFFICE_CARDS.find((c) => c.id === asked)?.id ?? view.offices.find((o) => o.focusIds.includes(asked))?.id ?? null;
  const on = first(p.on);
  const badDate = on !== null && (!isRealIsoDate(on) || on > today || on < stops(view, today)[0].date && view.events.length > 0);
  return {
    office, on: badDate || on === today ? null : on,
    notice: asked && !office ? "unknown-office" : badDate ? "bad-date" : null,
  };
}

export function powerHref({ office, on }: { office: OfficeId | null; on: string | null }): string {
  const q = new URLSearchParams({ ...(office && { office }), ...(on && { on }) }).toString();
  return q ? `/power?${q}` : "/power";
}

/** Offices whose name, holder title or short name matches; then those whose holder on `date` does. */
export function findOffices(q: string, view: PowerView, date: string): { id: OfficeId; match: "office" | "holder" }[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  const has = (s: string) => s.toLowerCase().includes(needle);
  const byName = (c: OfficeCard) => has(c.name) || (c.holderRole !== null && has(c.holderRole)) || !!OFFICE_SHORT[c.id]?.includes(needle);
  const byHolder = (c: OfficeCard) => {
    const h = holderAt(c.id, view.offices.find((o) => o.id === c.id), date, date);
    return h.kind === "held" && has(h.term.name);
  };
  return [
    ...OFFICE_CARDS.filter(byName).map((c) => ({ id: c.id, match: "office" as const })),
    ...OFFICE_CARDS.filter((c) => !byName(c) && byHolder(c)).map((c) => ({ id: c.id, match: "holder" as const })),
  ];
}

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const longDate = (ymd: string) => DAY.format(new Date(ymd));
