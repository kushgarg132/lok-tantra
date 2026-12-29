import { prisma } from "@/lib/db";
import { loadSuppressions } from "@/lib/data/suppression";
import { z } from "zod";
import { proposalSchema } from "../contract";
import { httpGet } from "../fetch";
import { normalizeName, sharedInitials, trigramSimilarity } from "../match";
import type { Proposal, RawDoc, SourceAdapter } from "../types";
import { seatKey, stateKey } from "./sansad-ls";

// Photos of members of Parliament and of people with a Wikidata id (redesign phase 4a): Wikipedia's member lists say who sits
// where, Wikidata names the Commons file of each. Only the file is chosen here; lib/media/person-photos.ts checks its licence
// before it is stored or shown. The API (/w/api.php) is not used: robots.txt disallows it.

const WIKI = "https://en.wikipedia.org/wiki/";
const SPARQL = "https://query.wikidata.org/sparql";
const LISTS = [
  { key: "lok-sabha", page: "List_of_members_of_the_18th_Lok_Sabha" },
  { key: "rajya-sabha", page: "List_of_current_members_of_the_Rajya_Sabha" },
];
const HOUSES = LISTS.map((l) => l.key);
/** Names per query: it is a GET, so its address must stay short. */
const BATCH = 60;

export interface Member { state: string; seat: string | null; article: string }
export interface PhotoItem { state: string | null; seat: string | null; article: string | null; qid: string; file: string | null }
/** `open`: people here without a photo. In the document they make it parse again after they change. */
export interface PhotoList { items: PhotoItem[]; open: string[] }

const link = (s: string) => /\[\[([^\]|#]+)(?:\|([^\]]*))?\]\]/.exec(s);

/** The rows of a member list: Lok Sabha rows name their seat, Rajya Sabha rows have the dates of a term. */
export function readMembers(wikitext: string): Member[] {
  const out: Member[] = [];
  for (const section of wikitext.split(/^(?===[^=])/m)) {
    const head = /^==\s*([^=\n]+?)\s*==/.exec(section)?.[1];
    if (!head) continue;
    const l = link(head), state = l ? l[2] ?? l[1] : head;
    for (const row of section.split(/\n\|-/)) {
      const seat = /\[\[[^\]|]*Lok Sabha constituency\|([^\]]+)\]\]/.exec(row);
      if (!seat && !/\d{2}-[A-Z][a-z]{2,8}-\d{4}/.test(row)) continue;
      const who = link(seat ? row.slice(seat.index + seat[0].length) : row)?.[1].trim();
      if (who) out.push({ state, seat: seat ? seat[1].trim() : null, article: who });
    }
  }
  return out;
}

type Binding = Record<string, { value: string } | undefined>;
async function sparql(query: string): Promise<Binding[]> {
  const res = await httpGet(`${SPARQL}?query=${encodeURIComponent(query)}`, "application/sparql-results+json");
  return (JSON.parse(res.body) as { results: { bindings: Binding[] } }).results.bindings;
}
const batches = <T,>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / BATCH) }, (_, i) => xs.slice(i * BATCH, (i + 1) * BATCH));
const tail = (iri: string) => iri.slice(iri.lastIndexOf("/") + 1);
const fileOf = (b: Binding) => (b.img ? tail(b.img.value) : null);

/** Wikidata id and Commons file of each article that exists under exactly this title. */
async function byTitle(titles: string[]): Promise<Map<string, { qid: string; file: string | null }>> {
  const out = new Map<string, { qid: string; file: string | null }>();
  for (const part of batches(titles)) {
    const names = part.map((t) => `${JSON.stringify(t[0].toUpperCase() + t.slice(1))}@en`).join(" ");
    for (const b of await sparql(`SELECT ?t ?p (MIN(?i) AS ?img) WHERE { VALUES ?t { ${names} } ?a schema:name ?t; schema:isPartOf <https://en.wikipedia.org/>; schema:about ?p. OPTIONAL { ?p wdt:P18 ?i } } GROUP BY ?t ?p`)) {
      out.set(b.t!.value, { qid: tail(b.p!.value), file: fileOf(b) });
    }
  }
  return out;
}

/** The article a moved title now points to, or null. */
async function movedTo(title: string): Promise<string | null> {
  try {
    const { body } = await httpGet(`${WIKI}${encodeURIComponent(title.replace(/ /g, "_"))}?action=raw`);
    return /^\s*#REDIRECT\s*:?\s*\[\[([^\]|#]+)/i.exec(body)?.[1].trim() ?? null;
  } catch (e) {
    if ((e as { httpStatus?: number }).httpStatus === 404) return null; // no article yet
    throw e;
  }
}

/** Sitting members of both Houses, from their open Tenures. */
async function sitting() {
  const rows = await prisma.tenure.findMany({
    where: { endDate: null, position: { institution: { slug: { in: HOUSES } } } },
    select: { person: { select: { id: true, name: true, photoUrl: true, stateCode: true, constituency: true } }, position: { select: { institution: { select: { slug: true } } } } },
  });
  return rows.map((r) => ({ ...r.person, house: r.position.institution.slug }));
}
type Sitting = Awaited<ReturnType<typeof sitting>>[number];

/** One name inside the other ("Shripad Naik", "Shripad Yesso Naik"), the same initials, or nearly the same letters. */
function sameName(a: string, b: string): boolean {
  const [short, long] = [a, b].map((n) => normalizeName(n).split(" ")).sort((x, y) => x.length - y.length);
  return (short.length > 1 && short.every((w) => long.includes(w))) || sharedInitials(a, b) > 0 || trigramSimilarity(a, b) >= 0.6;
}

const listOf = (doc: RawDoc) => JSON.parse(doc.body) as PhotoList;

export const commonsPhotos: SourceAdapter = {
  id: "commons-photos",
  scraperSource: "WIKIDATA",
  cadence: "20 2 * * 6",
  finalOn429: true,
  reviewNewIds: true, // a proposal with a `person` hint is a doubtful match: a human decides
  schema: proposalSchema("person", "update", z.object({ photoUrl: z.string() }).strict(), true).partial({ person: true }),
  expectsItems: true,
  maxUpdateRatio: 1, // it only fills empty photos, so the first run may touch every member

  async fetch(): Promise<RawDoc[]> {
    const members = await sitting();
    const docs: RawDoc[] = [];
    const add = (key: string, url: string, items: PhotoItem[], open: string[]) =>
      docs.push({ key, url, body: JSON.stringify({ items, open: open.sort() } satisfies PhotoList), contentType: "application/json" });
    for (const { key, page } of LISTS) {
      const rows = readMembers((await httpGet(`${WIKI}${page}?action=raw`)).body);
      const found = await byTitle(Array.from(new Set(rows.map((r) => r.article))));
      const moved = new Map<string, string>();
      for (const { article } of rows) if (!found.has(article) && !moved.has(article)) {
        const to = await movedTo(article);
        if (to) moved.set(article, to);
      }
      const later = moved.size ? await byTitle(Array.from(new Set(moved.values()))) : new Map();
      add(key, `${WIKI}${page}`, rows.flatMap((r) => { const hit = found.get(r.article) ?? later.get(moved.get(r.article)); return hit ? [{ ...r, ...hit }] : []; }),
        members.filter((m) => m.house === key && !m.photoUrl).map((m) => m.id));
    }
    const ids = await prisma.externalId.findMany({ where: { system: "wikidata", entityType: "person" }, select: { value: true, entityId: true } });
    const bare = new Set((await prisma.person.findMany({ where: { id: { in: ids.map((i) => i.entityId) }, photoUrl: null }, select: { id: true } })).map((p) => p.id));
    const items: PhotoItem[] = [];
    for (const part of batches(ids.filter((i) => bare.has(i.entityId)).map((i) => i.value).sort())) {
      for (const b of await sparql(`SELECT ?p (MIN(?i) AS ?img) WHERE { VALUES ?p { ${part.map((q) => `wd:${q}`).join(" ")} } ?p wdt:P18 ?i } GROUP BY ?p`)) {
        items.push({ state: null, seat: null, article: null, qid: tail(b.p!.value), file: fileOf(b) });
      }
    }
    if (items.length) add("wikidata-ids", "https://www.wikidata.org/", items, []);
    return docs;
  },

  async parse(doc: RawDoc): Promise<Proposal[]> {
    const [members, ids, states, hidden] = await Promise.all([
      sitting(), prisma.externalId.findMany({ where: { system: "wikidata", entityType: "person" }, select: { value: true, entityId: true } }),
      prisma.stateUT.findMany({ select: { name: true, code: true } }), loadSuppressions(["Person"]),
    ]);
    const known = new Map(ids.map((i) => [i.value, i.entityId]));
    const hasId = new Set(ids.map((i) => i.entityId));
    const codes = new Map(states.map((s) => [stateKey(s.name), s.code]));
    const names = new Map(states.map((s) => [s.code, s.name]));
    const linked = new Map((await prisma.person.findMany({ where: { id: { in: Array.from(known.values()) } }, select: { id: true, photoUrl: true } })).map((p) => [p.id, p]));
    return listOf(doc).items.flatMap((x): Proposal[] => {
      if (!x.file) return [];
      const code = x.state ? codes.get(stateKey(x.state)) ?? null : null;
      const near: Sitting[] = !x.article ? [] : members.filter((m) => m.house === doc.key && (x.seat
        ? !!m.constituency && m.stateCode === code && seatKey(names.get(code ?? "") ?? "", m.constituency) === seatKey(x.state!, x.seat)
        : (m.stateCode || null) === code));
      const same = near.filter((m) => sameName(m.name, x.article!));
      const like = near.filter((m) => trigramSimilarity(m.name, x.article!) >= (x.seat ? 0.2 : 0.4));
      const mapped = known.get(x.qid);
      // A State alone does not tell "Sanjay Singh" from "Sanjay Kumar Singh": without a seat the names must be equal.
      const exact = (m: Sitting) => !!x.seat || normalizeName(m.name) === normalizeName(x.article!) || sharedInitials(m.name, x.article!) > 0;
      const sure = mapped ? linked.get(mapped) : same.length === 1 && exact(same[0]) ? same[0] : undefined;
      const target = sure ?? (same.length === 1 ? same[0] : !same.length && like.length === 1 ? like[0] : undefined);
      if (target && !mapped && hasId.has(target.id)) return []; // another id in the same system is another person
      if (!target || target.photoUrl || hidden.has("Person", target.id, "photoUrl")) return [];
      return [{
        entityType: "person", op: "update", matchKey: `wikidata:${x.qid}:photo`, entityId: target.id, group: "Photos",
        after: { photoUrl: `https://commons.wikimedia.org/wiki/Special:FilePath/${x.file}?width=400` }, sourceUrl: `https://www.wikidata.org/wiki/${x.qid}`,
        ...(sure ? {} : { person: { system: "wikidata", value: x.qid, name: x.article!, ...(code ? { stateCode: code } : {}), ...(x.seat ? { constituency: x.seat } : {}) } }),
      }];
    });
  },

  countItems: (doc) => listOf(doc).items.length,

  async recordCounts() {
    const n = (await sitting()).length + (await prisma.externalId.count({ where: { system: "wikidata", entityType: "person" } }));
    return { active: n, total: n };
  },
};
