import { getOfficeView, officeRefs } from "@/lib/data/office";
import { getJurisdictionView } from "@/lib/data/jurisdiction";
import type { AnswerCard, AskChoice, Missing, NearestLink } from "@/types/answer-card";
import type { OfficeView } from "@/types/views/office";
import { officeHolder } from "./office-holder";
import { matchPlaces, type Place } from "./places";

// "Who is my MP?", "Who is the MP for Varanasi?" (Story 12.3). We never guess where someone lives: without a place Ask
// offers the States, then the State's constituencies. The answer is the holder of the seat, an Office like any other.

export type MyRepsSlots = { positionId: string } | { mla: true };

/** Group 1 is the whole phrase; `slots` splits it. */
const patterns = [/^(?:(?:who(?:['’]?s| is| are)|find|show(?: me)?|tell me about) )?((?:my|our) (?:mlas|mps)|(?:my|our|the) (?:mla|mp|member of (?:parliament|legislative assembly|lok sabha)|(?:elected )?representatives?)(?: (?:in|for|from|of) .+)?)$/];
// "member of parliament" holds an "of" itself.
const KIND = /^(member of (?:parliament|legislative assembly|lok sabha)|\S+(?: representatives?)?)/;

const choice = (p: Place): AskChoice => ({ label: p.kind === "PC" && p.parent ? `${p.name}, ${p.parent.name}` : p.name,
  question: `Who is the MP for ${p.name}${p.kind === "PC" && p.parent ? `, ${p.parent.name}` : ""}?` });

async function slots(phrase: string): Promise<MyRepsSlots | { choices: AskChoice[] } | null> {
  const rest = phrase.replace(/^(?:my|our|the) /, "");
  const kind = KIND.exec(rest)?.[1] ?? "";
  // No MLA is on record until the results come (Story 10.7), so no place would help.
  if (/mla|assembly/.test(kind)) return { mla: true };
  const where = /^ (?:in|for|from|of) (.+)$/.exec(rest.slice(kind.length))?.[1];
  if (!where) {
    const india = await getJurisdictionView("IN");
    return india && { choices: india.children.filter((c) => c.kind === "STATE").map((c) => choice({ ...c, parent: null } as Place)) };
  }
  const places = await matchPlaces(where);
  // A name that is a State and its one seat (Sikkim) means the seat here.
  const pcs = places.filter((p) => p.kind === "PC");
  if (pcs.length > 1) return { choices: pcs.map(choice) };
  const state = places.find((p) => p.kind === "STATE");
  const view = pcs.length ? await getJurisdictionView(pcs[0].code) : state ? await getJurisdictionView(state.code) : null;
  if (!view) return null;
  if (view.lokSabha.length === 1) return { positionId: view.lokSabha[0].id };
  return view.lokSabha.length ? { choices: view.lokSabha.flatMap((x) => (x.constituency
    ? [choice({ ...x.constituency, kind: "PC", parent: { code: view.code, name: view.name } })] : [])) } : null;
}

const query = async (s: MyRepsSlots, asOf: string) => ("mla" in s ? s : getOfficeView(s.positionId, new Date(asOf), new Date()));
const refs = async (s: MyRepsSlots, asOf: string) => ("mla" in s ? [] : officeRefs(s.positionId, new Date(asOf)));

function template(row: OfficeView | { mla: true }, question: string, asOf: string, today: string): Omit<AnswerCard, "slug"> | { nearest: NearestLink[]; missing: Missing } {
  if ("mla" in row) return { nearest: [{ ref: "", label: "Find your MP and MLA", href: "/me" }], missing: { office: "Member of the Legislative Assembly", layer: "STATE" } };
  return officeHolder.template(row, question, asOf, today);
}

export const myReps = { patterns, slots, query, refs, template };
