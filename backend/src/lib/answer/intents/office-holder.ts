import { followUpsFor } from "@/lib/answer/generate";
import { findOffice, getOfficeView, officeRefs } from "@/lib/data/office";
import type { AnswerCard, AskChoice, HolderBlock, Missing, NearestLink } from "@/types/answer-card";
import type { Provenance } from "@/types/provenance";
import type { OfficeView } from "@/types/views/office";

// "Who is the CM of Bihar?" (Story 12.2, D23): a stored Tenure or Vacancy, phrased by a template. No generated text.

export type OfficeHolderSlots = { positionId: string };

/** Matched on the question in lower case; group 1 is the phrase that may name an Office. */
const patterns = [
  /^who(?:['’]?s| is| are)? (.+)$/,
  /^(?:what(?:['’]?s| is) )?(?:the )?name of (.+)$/,
  /^name (.+)$/,
];

async function slots(phrase: string): Promise<OfficeHolderSlots | { choices: AskChoice[] } | null> {
  const { office, choices } = await findOffice(phrase);
  if (office) return { positionId: office.id };
  // An Office's full title always names it alone, so the choice is just a clearer question.
  return choices.length ? { choices: choices.map((o) => ({ label: o.title, question: `Who is the ${o.title}?` })) } : null;
}

/** The Office on `asOf`; null when it is unknown or hidden. */
const query = ({ positionId }: OfficeHolderSlots, asOf: string) => getOfficeView(positionId, new Date(asOf), new Date());

/** Entities whose change makes the card stale (Story 12.7). */
const refs = ({ positionId }: OfficeHolderSlots, asOf: string) => officeRefs(positionId, new Date(asOf));

export const distinct = (ps: Provenance[]) =>
  Array.from(new Map(ps.map((p) => [`${p.source.url}|${p.sourceUpdated}|${p.lastChecked}`, p])).values());

/** "Member of Lok Sabha, Varanasi (Uttar Pradesh)" as it reads after "is the". */
export const officePhrase = (title: string) => title.replace(/^(Member of Lok Sabha), (.+) \((.+)\)$/, (_, m, pc, state) => `${m} for ${pc === state ? pc : `${pc}, ${state}`}`).replace(/^(Member of Rajya Sabha), /, "$1 for ");

/** The card, or where to look when we hold no sourced holder and no sourced Vacancy for the Office. */
function template(o: OfficeView, question: string, asOf: string, today: string): Omit<AnswerCard, "slug"> | { nearest: NearestLink[]; missing: Missing } {
  const held = o.current.flatMap((h) => (h.provenance ? [{ ...h, provenance: h.provenance }] : [])); // unsourced: not shown
  const vacancy = !o.current.length && o.vacancy?.provenance ? { ...o.vacancy, provenance: o.vacancy.provenance } : null;
  if (!held.length && !vacancy) return { nearest: [{ ref: o.institution.name, label: o.title, href: `/o/${o.id}` }], missing: { office: o.title, layer: o.layer } };

  const past = asOf < today;
  const names = held.map((h) => h.person.name).join(" and ");
  const verb = held.length > 1 ? (past ? "were" : "are") : past ? "was" : "is";
  const block: HolderBlock = {
    type: "holder", office: { id: o.id, title: o.title }, beta: o.layer === "DISTRICT",
    holders: held.map((h) => ({ name: h.person.name, slug: h.person.slug, since: h.startDate, sinceApproximate: h.startDateApproximate, stale: h.stale })),
    vacant: vacancy && { since: vacancy.since, stale: vacancy.stale },
  };
  const sources = distinct(vacancy ? [vacancy.provenance] : held.map((h) => h.provenance));
  return {
    question, block, why: "", citations: [], followUps: followUpsFor(question), sources,
    shortAnswer: vacancy ? `The office of ${o.title} ${verb} vacant.` : `${names} ${verb} the ${officePhrase(o.title)}.`,
    provenance: { asOf, sources: Array.from(new Set(sources.map((s) => s.source.publisher))), neutralityChecked: true },
  };
}

export const officeHolder = { patterns, slots, query, refs, template };
