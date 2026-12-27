import { followUpsFor } from "@/lib/answer/generate";
import { getPersonView, personRefs } from "@/lib/data/person";
import type { AnswerCard, AskChoice, Missing, NearestLink, RecordBlock } from "@/types/answer-card";
import type { PersonView } from "@/types/views/person";
import { distinct, officePhrase } from "./office-holder";
import { matchPeople, personChoices } from "./people";

// "Tell me about X" (Story 12.3): the Offices X holds and held, each with its Source. No generated text.

export type PersonSlots = { personId: string };
const MAX_ROWS = 6;

const patterns = [
  /^(?:(?:please )?tell me (?:more )?about|about|profile of|details (?:of|about)) (.+)$/,
  /^who(?:['’]?s| is| was) (.+)$/,
];

async function slots(phrase: string, pick?: string): Promise<PersonSlots | { choices: AskChoice[] } | null> {
  const { one, matches } = await matchPeople(phrase, pick);
  if (one) return { personId: one.id };
  return matches.length ? { choices: await personChoices(matches, (p) => `Tell me about ${p.name}`) } : null;
}

const query = ({ personId }: PersonSlots) => getPersonView(personId); // freshness is today's; `template` picks the terms of the date
const refs = ({ personId }: PersonSlots) => personRefs(personId);

function template(p: PersonView, question: string, asOf: string, today: string): Omit<AnswerCard, "slug"> | { nearest: NearestLink[]; missing: Missing } {
  const name = p.name.value;
  // Terms on record by `asOf`; an unsourced one is not shown.
  const terms = p.tenures.flatMap((t) => (t.provenance && t.startDate <= asOf ? [{ ...t, provenance: t.provenance }] : []));
  if (!terms.length) return { nearest: [{ ref: "", label: name, href: `/p/${p.slug}` }], missing: { office: null, layer: p.rank } };
  const held = terms.filter((t) => t.endDate === null || t.endDate > asOf);
  const ended = terms.filter((t) => !held.includes(t));
  const shown = [...held, ...ended].slice(0, MAX_ROWS);
  const past = asOf < today;
  const block: RecordBlock = {
    type: "record", kind: "person", id: p.id, title: name, href: `/p/${p.slug}`, more: terms.length - shown.length,
    rows: shown.map((t) => ({ label: t.title, value: null, href: `/o/${t.positionId}`, from: t.startDate, fromApproximate: t.startDateApproximate,
      // A term that ended after `asOf` was still open on that date.
      to: t.endDate !== null && t.endDate <= asOf ? t.endDate : null, stale: t.stale, ...(t.layer === "DISTRICT" ? { beta: true } : {}) })),
  };
  const sources = distinct(shown.map((t) => t.provenance));
  return {
    question, block, why: "", citations: [], followUps: followUpsFor(question), sources,
    shortAnswer: held.length
      ? `${name} ${past ? "was" : "is"} ${held.slice(0, 2).map((t) => `the ${officePhrase(t.title)}`).join(" and ")}.`
      : `${name} was the ${officePhrase(ended[0].title)}. We have no current office on record.`,
    provenance: { asOf, sources: Array.from(new Set(sources.map((s) => s.source.publisher))), neutralityChecked: true },
  };
}

export const person = { patterns, slots, query, refs, template };
