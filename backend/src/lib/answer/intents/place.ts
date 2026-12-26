import { followUpsFor } from "@/lib/answer/generate";
import { getJurisdictionView } from "@/lib/data/jurisdiction";
import { getOfficeView, officeRefs } from "@/lib/data/office";
import type { AnswerCard, AskChoice, Missing, NearestLink, RecordBlock } from "@/types/answer-card";
import type { PlaceOffice } from "@/types/views/jurisdiction";
import { distinct } from "./office-holder";
import { matchPlaces } from "./places";

// "Tell me about Bihar" (Story 12.3): who holds the State's main Offices, or the constituency's seat. No generated text.

export type PlaceSlots = { code: string };
type Office = Pick<PlaceOffice, "id" | "title" | "holders" | "vacancy">;
type Row = { code: string; name: string; kind: string; parent: string | null; offices: Office[]; ministers: number };

const patterns = [
  /^(?:(?:please )?tell me (?:more )?about|about|details (?:of|about)|who (?:runs|governs|rules)) (?:the )?(?:(?:state|constituency|union territory) of )?(.+?)(?: (?:state|constituency))?$/,
];

async function slots(phrase: string): Promise<PlaceSlots | { choices: AskChoice[] } | null> {
  const places = await matchPlaces(phrase);
  // "Sikkim" is the State before it is its one seat.
  const one = places.find((p) => p.kind === "STATE") ?? (places.length === 1 ? places[0] : null);
  if (one) return { code: one.code };
  return places.length ? { choices: places.map((p) => { const label = p.parent ? `${p.name}, ${p.parent.name}` : p.name; return { label, question: `Tell me about ${label}` }; }) } : null;
}

async function query({ code }: PlaceSlots, asOf: string): Promise<Row | null> {
  const now = new Date(asOf);
  const v = await getJurisdictionView(code, now, new Date());
  if (!v) return null;
  const seat = v.kind === "PC" && v.lokSabha[0] ? await getOfficeView(v.lokSabha[0].id, now, new Date()) : null;
  return {
    code: v.code, name: v.name, kind: v.kind, parent: v.parent?.name ?? null,
    offices: seat ? [{ id: seat.id, title: seat.title, holders: seat.current, vacancy: seat.vacancy }] : v.leadership.filter((o) => o.role !== "minister"),
    ministers: v.leadership.filter((o) => o.role === "minister" && o.holders.length).length,
  };
}

// shortcut: an Office hidden now is not among the refs, so un-hiding it shows within a day (store.ts), not at once.
async function refs(s: PlaceSlots, asOf: string): Promise<string[]> {
  const row = await query(s, asOf);
  return Array.from(new Set((await Promise.all((row?.offices ?? []).map((o) => officeRefs(o.id, new Date(asOf))))).flat()));
}

function template(p: Row, question: string, asOf: string, today: string): Omit<AnswerCard, "slug"> | { nearest: NearestLink[]; missing: Missing } {
  const href = `/place/${p.code}`;
  const known = p.offices.flatMap((o) => {
    const holders = o.holders.flatMap((h) => (h.provenance ? [{ ...h, provenance: h.provenance }] : []));
    if (holders.length) return [{ o, names: holders.map((h) => h.person.name).join(" and ") as string | null, from: holders[0].startDate,
      fromApproximate: holders[0].startDateApproximate, stale: holders.some((h) => h.stale), provenances: holders.map((h) => h.provenance) }];
    return o.vacancy?.provenance ? [{ o, names: null as string | null, from: o.vacancy.since, fromApproximate: false, stale: o.vacancy.stale, provenances: [o.vacancy.provenance] }] : [];
  });
  if (!known.length) return { nearest: [{ ref: "", label: p.name, href }], missing: { office: null, layer: p.kind === "PC" ? "PARLIAMENT" : "STATE" } };
  const verb = asOf < today ? "was" : "is";
  const lead = known.filter((k) => k.names).slice(0, 2);
  const sources = distinct(known.flatMap((k) => k.provenances));
  const block: RecordBlock = {
    type: "record", kind: "place", id: p.code, title: p.name, href, more: p.offices.length - known.length + p.ministers,
    rows: known.map((k) => ({ label: k.o.title, value: k.names ?? "Vacant", href: `/o/${k.o.id}`, from: k.from, fromApproximate: k.fromApproximate, to: null, stale: k.stale })),
  };
  return {
    question, block, why: "", citations: [], followUps: followUpsFor(question), sources,
    shortAnswer: p.kind === "PC"
      ? `${p.name} is a Lok Sabha constituency${p.parent && p.parent !== p.name ? ` in ${p.parent}` : ""}. ${known[0].names ? `${known[0].names} ${verb} its member.` : `The seat ${verb} vacant.`}`
      : lead.length ? `${lead.map((k) => `${k.names} ${verb} the ${k.o.title}`).join(", and ")}.` : `The office of ${known[0].o.title} ${verb} vacant.`,
    provenance: { asOf, sources: Array.from(new Set(sources.map((s) => s.source.publisher))), neutralityChecked: true },
  };
}

export const place = { patterns, slots, query, refs, template };
