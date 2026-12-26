import { followUpsFor } from "@/lib/answer/generate";
import { findParties, getGroup } from "@/lib/data/group";
import type { AnswerCard, AskChoice, Missing, NearestLink, TableBlock } from "@/types/answer-card";
import type { GroupKind, GroupView } from "@/types/views/group";
import { distinct } from "./office-holder";
import { matchPlaces } from "./places";

// "Bihar council of ministers", "List all Chief Ministers", "BJP MPs" (Story 12.8): the first rows of a group table, with a
// link to the rest. Only a phrase that is a group and nothing else: "How do MPs vote?" stays a civics question.

export type GroupSlots = { kind: GroupKind; id: string };
const ROWS = 10;

const patterns = [/^(.*\b(?:ministers|cabinet|governors|cms|speakers|chief secretaries|dgps|police chiefs|chief justices|mps|members of parliament|members of (?:the )?(?:lok|rajya) sabha|(?:lok|rajya) sabha members)\b.*)$/];
/** "who are", "list all", "show me the": what a request for a list starts with. */
const LEAD = /^(?:(?:please|can you|could you|list|show|give|me|name|who are|who is in|who's in|all|every|the|a|full|complete|current|present|list of|members of (?=.*(?:council|cabinet)))(?: |$))+/;
const OFFICES: [RegExp, string][] = [
  [/^(?:chief ministers|cms)$/, "chief-minister"], [/^(?:governors|state governors)$/, "governor"], [/^(?:assembly )?speakers$/, "speaker"],
  [/^chief secretaries$/, "chief-secretary"], [/^(?:dgps|police chiefs)$/, "police-head"], [/^(?:high court )?chief justices$/, "chief-justice"],
];
const EVERYWHERE = / (?:of|in|from|across) (?:all |every |the |indian )*(?:india|states?|country|high courts)$/;
const COUNCIL = /^(?:(.+?)(?:'s)? )?(?:council of ministers|cabinet(?: ministers)?|ministers)(?: (?:of|in|for) (?:the )?(.+))?$/;
const MPS = /^(?:(.+?)(?:'s)? )?(?:mps|members of parliament|members)(?: (?:of|from|in) (?:the )?(.+))?$/;

async function slots(phrase: string): Promise<GroupSlots | { choices: AskChoice[] } | null> {
  const lead = LEAD.exec(phrase)?.[0] ?? "";
  const core = phrase.slice(lead.length);
  const office = OFFICES.find(([re]) => re.test(core.replace(EVERYWHERE, "")));
  if (office) return { kind: "offices", id: office[1] };
  const state = async (name: string) => (await matchPlaces(name)).find((p) => p.kind === "STATE")?.code ?? null;

  const council = COUNCIL.exec(core);
  if (council) {
    const where = council[1] ?? council[2];
    // "Council of Ministers" alone is a civics topic; "list the ministers" asks for names.
    if (!where) return lead.trim() && lead.trim() !== "the" ? { kind: "council", id: "IN" } : null;
    if (/^(?:union|central|india|indian|modi|union government|government of india|central government)$/.test(where)) return { kind: "council", id: "IN" };
    const code = await state(where);
    return code ? { kind: "council", id: code } : null;
  }
  const mps = MPS.exec(core);
  const of = mps && (mps[1] ?? mps[2]);
  if (!of) return null;
  const house = /^(lok|rajya) sabha$/.exec(of);
  if (house) return { kind: "mps", id: `${house[1]}-sabha` };
  const code = await state(of);
  if (code) return { kind: "mps", id: code };
  const parties = await findParties(of);
  if (parties.length === 1) return { kind: "party", id: parties[0].id };
  return parties.length ? { choices: parties.map((p) => ({ label: p.name, question: `List the MPs of ${p.name}` })) } : null;
}

const query = ({ kind, id }: GroupSlots, asOf: string) => getGroup(kind, id, { limit: ROWS, offset: 0 }, new Date(asOf), new Date());

// shortcut: only the rows shown are refs (a House has 543 seats), so a change further down shows within a day (store.ts).
async function refs(slots: GroupSlots, asOf: string): Promise<string[]> {
  const g = await query(slots, asOf);
  return Array.from(new Set((g?.data ?? []).flatMap((r) => [r.office.id, ...(r.holder ? [r.holder.tenureId, r.holder.person.id] : [])])));
}

const href = (kind: GroupKind, id: string) => `/groups/${kind}/${id}`;

function template(g: GroupView, question: string, asOf: string, today: string): Omit<AnswerCard, "slug"> | { nearest: NearestLink[]; missing: Missing } {
  const sources = distinct(g.data.flatMap((r) => [r.holder?.provenance, r.vacancy?.provenance].filter((p) => p != null)));
  if (!g.held || !sources.length) {
    return { nearest: [{ ref: "", label: g.title, href: href(g.kind, g.id) }], missing: { office: g.title, layer: g.id === "IN" ? "UNION" : g.kind === "mps" || g.kind === "party" ? "PARLIAMENT" : "STATE" } };
  }
  const block: TableBlock = { type: "table", kind: g.kind, id: g.id, title: g.title, href: href(g.kind, g.id), order: g.order, rows: g.data, total: g.total };
  const past = asOf < today;
  return {
    question, block, why: "", citations: [], followUps: followUpsFor(question), sources,
    // A council has no fixed size, so what is missing is named, not counted.
    shortAnswer: `${g.title}: ${g.held === g.total || g.kind === "council" ? g.held : `${g.held} of ${g.total}`} on record${past ? " on that date" : ""}.${g.missing.length ? ` Not available: ${g.missing.join("; ")}.` : ""}`,
    provenance: { asOf, sources: Array.from(new Set(sources.map((s) => s.source.publisher))), neutralityChecked: true },
  };
}

export const group = { patterns, slots, query, refs, template };
