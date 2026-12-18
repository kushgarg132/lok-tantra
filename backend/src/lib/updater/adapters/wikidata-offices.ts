import { prisma } from "@/lib/db";
import { z } from "zod";
import { aliasSchema, proposalSchema } from "../contract";
import { httpGet } from "../fetch";
import type { Proposal, RawDoc, SourceAdapter } from "../types";

// Office holders from Wikidata (Story 5.4): P39 "position held" with P580 start / P582 end, one doc per mapped office.

/** National-layer offices with Wikidata data (probed 2026-12-16). Seeded as Positions by prisma/seed-external-ids.ts. */
export const OFFICE_QIDS = [
  { qid: "Q313383",   title: "President of India",                       institution: "president" },
  { qid: "Q1641162",  title: "Vice President of India",                  institution: "vice-president" },
  { qid: "Q192711",   title: "Prime Minister of India",                  institution: "pm" },
  { qid: "Q3243690",  title: "Chief Justice of India",                   institution: "supreme-court" },
  { qid: "Q3344881",  title: "Speaker of the Lok Sabha",                 institution: "lok-sabha" },
  { qid: "Q5261001",  title: "Deputy Chairman of the Rajya Sabha",       institution: "rajya-sabha" },
  { qid: "Q3522413",  title: "Chief Election Commissioner of India",     institution: "eci" },
  { qid: "Q3519973",  title: "Comptroller and Auditor General of India", institution: "cag" },
  { qid: "Q16148198", title: "Cabinet Secretary of India",               institution: "cabinet-secretary" },
  // Story 9.2: the Leaders of Opposition. Wikidata is behind for the Rajya Sabha one; hand entries fill the gap.
  { qid: "Q63098715", title: "Leader of the Opposition in the Lok Sabha",  institution: "lok-sabha" },
  { qid: "Q63098740", title: "Leader of the Opposition in the Rajya Sabha", institution: "rajya-sabha" },
] as const;

const ENDPOINT = "https://query.wikidata.org/sparql";
const QID = /^Q\d+$/;

/** All P39 statements for one office: holder, English (else multilingual) name, DOB, image, start/end with precision. */
export const sparqlFor = (officeQid: string) => {
  if (!QID.test(officeQid)) throw new Error(`not a QID: ${officeQid}`);
  return `SELECT ?st ?holder (MIN(COALESCE(?en, ?mul)) AS ?label) (MIN(?dob) AS ?birth) (MIN(STR(?img)) AS ?image) ?start ?startPrec ?end ?endPrec WHERE {
  ?holder p:P39 ?st . ?st ps:P39 wd:${officeQid} .
  FILTER NOT EXISTS { ?st wikibase:rank wikibase:DeprecatedRank }
  OPTIONAL { ?st pqv:P580 ?sv . ?sv wikibase:timeValue ?start ; wikibase:timePrecision ?startPrec }
  OPTIONAL { ?st pqv:P582 ?ev . ?ev wikibase:timeValue ?end ; wikibase:timePrecision ?endPrec }
  OPTIONAL { ?holder rdfs:label ?en FILTER(lang(?en) = "en") }
  OPTIONAL { ?holder rdfs:label ?mul FILTER(lang(?mul) = "mul") }
  OPTIONAL { ?holder p:P569/psv:P569 ?dv . ?dv wikibase:timeValue ?dob ; wikibase:timePrecision 11 }
  OPTIONAL { ?holder wdt:P18 ?img }
}
GROUP BY ?st ?holder ?start ?startPrec ?end ?endPrec
ORDER BY ?st ?start ?end`;
};

/**
 * Wikidata time + precision → YYYY-MM-DD and whether it is approximate; null below year precision or when unparseable.
 * A month- or year-precision end is the last day of that period, so it never falls before a day-precision start in it.
 */
export function toDate(value: string | undefined, precision: string | undefined, end = false): { date: string; approximate: boolean } | null {
  const m = value?.match(/^\+?(\d{4})-(\d{2})-(\d{2})T/);
  const prec = Number(precision);
  if (!m || !(prec >= 9)) return null;
  const [, y, mo, d] = m;
  if (prec >= 11) {
    const dt = new Date(`${y}-${mo}-${d}T00:00:00Z`);
    return isNaN(dt.getTime()) || !dt.toISOString().startsWith(`${y}-${mo}-${d}`) ? null : { date: `${y}-${mo}-${d}`, approximate: false };
  }
  const month = prec === 10 && mo !== "00" && Number(mo) <= 12 ? mo : null;
  if (!end) return { date: `${y}-${month ?? "01"}-01`, approximate: true };
  const last = month ? new Date(Date.UTC(Number(y), Number(month), 0)) : new Date(Date.UTC(Number(y), 11, 31));
  return { date: `${y}-${last.toISOString().slice(5, 10)}`, approximate: true };
}

type Binding = Record<string, { value: string } | undefined>;
interface Stmt {
  id: string; holder: string; name: string; dob: string | null; image: string | null;
  start: ReturnType<typeof toDate>; end: ReturnType<typeof toDate>;
  /** Wikidata has an end the feed cannot read (precision below year): flagged `end_invalid`, never taken as open. */
  endUnreadable: string | null;
}
const prec = (b: Binding, k: string) => Number(b[k]?.value ?? -1);

const tail = (iri = "") => iri.slice(iri.lastIndexOf("/") + 1);
const photo = (img?: string) => {
  if (!img) return null;
  const file = img.replace(/^https?:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\//, "");
  return file === img ? null : `https://commons.wikimedia.org/wiki/Special:FilePath/${file}?width=400`;
};

function statements(body: string): Stmt[] {
  const json = JSON.parse(body) as { results?: { bindings?: Binding[] } };
  if (!Array.isArray(json.results?.bindings)) throw new Error("wikidata-offices: response has no results.bindings");
  // A statement with two start (or end) values appears once per value: keep the most precise, then the earliest.
  const rows = [...json.results!.bindings!].sort((a, b) =>
    (a.st?.value ?? "").localeCompare(b.st?.value ?? "") || prec(b, "startPrec") - prec(a, "startPrec") || (a.start?.value ?? "").localeCompare(b.start?.value ?? "")
    || prec(b, "endPrec") - prec(a, "endPrec") || (a.end?.value ?? "").localeCompare(b.end?.value ?? ""));
  const seen = new Map<string, Stmt>();
  for (const b of rows) {
    const id = tail(b.st?.value), holder = tail(b.holder?.value);
    if (!id || !QID.test(holder) || seen.has(id)) continue;
    const dob = toDate(b.birth?.value, "11");
    seen.set(id, {
      id, holder, name: b.label?.value?.trim() ?? "", dob: dob?.date ?? null, image: photo(b.image?.value),
      start: toDate(b.start?.value, b.startPrec?.value), end: toDate(b.end?.value, b.endPrec?.value, true),
      endUnreadable: b.end && !toDate(b.end.value, b.endPrec?.value, true) ? b.end.value : null,
    });
  }
  return Array.from(seen.values()).sort((a, b) => a.id.localeCompare(b.id));
}

/** Mappings the adapter reads (no writes): office QID → positionId, person QIDs, statement → open/closed tenure. */
async function mappings(officeQid?: string) {
  const [positions, people, stmts] = await Promise.all([
    prisma.externalId.findMany({ where: { system: "wikidata", entityType: "position", ...(officeQid ? { value: officeQid } : {}) }, select: { value: true, entityId: true } }),
    prisma.externalId.findMany({ where: { system: "wikidata", entityType: "person" }, select: { value: true } }),
    prisma.externalId.findMany({ where: { system: "wikidata-stmt", entityType: "tenure" }, select: { value: true, entityId: true } }),
  ]);
  const tenures = stmts.length ? await prisma.tenure.findMany({
    where: { id: { in: stmts.map((s) => s.entityId) } }, select: { id: true, startDate: true, endDate: true, startDateApproximate: true },
  }) : [];
  const byId = new Map(tenures.map((t) => [t.id, t]));
  return {
    positions: new Map(positions.map((p) => [p.value, p.entityId])),
    people: new Set(people.map((p) => p.value)),
    tenures: new Map(stmts.flatMap((s) => (byId.get(s.entityId) ? [[s.value, byId.get(s.entityId)!] as const] : []))),
  };
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

export const wikidataOffices: SourceAdapter = {
  id: "wikidata-offices",
  scraperSource: "WIKIDATA",
  cadence: "15 */6 * * *",
  schema: z.union([
    proposalSchema("person", "create", z.object({ name: z.string(), dateOfBirth: z.string().optional(), photoUrl: z.string().optional(), aliases: z.array(aliasSchema).optional() }).strict(), true),
    proposalSchema("tenure", "create", z.object({
      personQid: z.string(), positionId: z.string(), startDate: z.string().nullable(), endDate: z.string().nullable(),
      startDateApproximate: z.boolean(), statementId: z.string(),
    }).strict()),
    proposalSchema("tenure", "update", z.object({ startDate: z.string(), startDateApproximate: z.boolean() }).strict()),
    proposalSchema("tenure", "close", z.object({ endDate: z.string() }).strict()),
  ]),
  expectsItems: true,
  importTypes: ["json"], // a saved SPARQL result of one office (Story 8.8)
  importKey: "Wikidata QID of the office, e.g. Q192711",

  async fetch(): Promise<RawDoc[]> {
    const { positions } = await mappings();
    const docs: RawDoc[] = [];
    for (const qid of Array.from(positions.keys()).sort()) {
      const res = await httpGet(`${ENDPOINT}?query=${encodeURIComponent(sparqlFor(qid))}`, "application/sparql-results+json");
      docs.push({ key: qid, url: `https://www.wikidata.org/wiki/${qid}`, body: res.body, contentType: res.contentType });
    }
    return docs;
  },

  async parse(doc: RawDoc): Promise<Proposal[]> {
    const m = await mappings(doc.key);
    const positionId = m.positions.get(doc.key);
    if (!positionId) return []; // office unmapped since fetch
    const out: Proposal[] = [];
    const created = new Set<string>();
    const stmts = statements(doc.body);
    // Wikidata often repeats a term as two statements (same holder, same start): one tenure, the first statement wins.
    const term = (s: Stmt) => (s.start ? `${s.holder}|${s.start.date}` : null);
    const terms = new Set(stmts.filter((s) => m.tenures.has(s.id)).map(term).filter(Boolean));
    for (const s of stmts) {
      const tenure = m.tenures.get(s.id);
      if (!tenure && term(s)) {
        if (terms.has(term(s))) continue;
        terms.add(term(s));
      }
      const sourceUrl = `https://www.wikidata.org/wiki/${s.holder}`;
      const matchKey = `wikidata-stmt:${s.id}`;
      if (!tenure) {
        if (!m.people.has(s.holder) && !created.has(s.holder)) {
          created.add(s.holder);
          const after: Record<string, unknown> = { name: s.name };
          if (s.dob) after.dateOfBirth = s.dob;
          if (s.image) after.photoUrl = s.image;
          out.unshift({ // person creates first: they apply before the tenures that need them
            entityType: "person", op: "create", matchKey: `wikidata:${s.holder}`, sourceUrl, after,
            person: { system: "wikidata", value: s.holder, name: s.name, ...(s.dob ? { dateOfBirth: s.dob } : {}) },
          });
        }
        out.push({ entityType: "tenure", op: "create", matchKey, sourceUrl, after: {
          personQid: s.holder, positionId, startDate: s.start?.date ?? null, endDate: s.end?.date ?? s.endUnreadable,
          startDateApproximate: s.start?.approximate ?? false, statementId: s.id,
        } });
        continue;
      }
      // Mapped statement: close an open tenure once Wikidata has an end; correct a changed start.
      if (s.start && (s.start.date !== ymd(tenure.startDate) || s.start.approximate !== tenure.startDateApproximate)) {
        out.push({ entityType: "tenure", op: "update", matchKey, sourceUrl, entityId: tenure.id,
          after: { startDate: s.start.date, startDateApproximate: s.start.approximate } });
      }
      const end = s.end?.date ?? s.endUnreadable;
      if (!tenure.endDate && end) {
        out.push({ entityType: "tenure", op: "close", matchKey, sourceUrl, entityId: tenure.id, after: { endDate: end } });
      }
    }
    return out;
  },

  /** Statements in the doc: most runs propose nothing (all mapped), which is not a layout change. */
  countItems: (doc) => statements(doc.body).length,

  // Story 8.4: the doc of an office confirms that office's Wikidata-managed Tenures (those with a wikidata-stmt id);
  // a hand-entered Tenure on the same Position is not confirmed by Wikidata.
  async checkedScope(doc) {
    const m = await mappings(doc.key);
    const positionId = m.positions.get(doc.key);
    if (!positionId) return { entityType: "tenure", rows: [] };
    // Only statements still in this doc: a Tenure whose statement Wikidata dropped is not confirmed by it.
    const inDoc = new Set(statements(doc.body).map((s) => s.id));
    const ids = (await prisma.tenure.findMany({ where: { positionId }, select: { id: true } })).map((t) => t.id);
    const stmts = ids.length ? await prisma.externalId.findMany({
      where: { system: "wikidata-stmt", entityType: "tenure", entityId: { in: ids } }, select: { value: true, entityId: true },
    }) : [];
    return { entityType: "tenure", rows: stmts.filter((x) => inDoc.has(x.value)).map((x) => ({ id: x.entityId, matchKey: `wikidata-stmt:${x.value}` })) };
  },

  async recordCounts() {
    const positionIds = (await prisma.externalId.findMany({ where: { system: "wikidata", entityType: "position" }, select: { entityId: true } })).map((p) => p.entityId);
    const [active, total] = await Promise.all([
      prisma.tenure.count({ where: { positionId: { in: positionIds }, endDate: null } }),
      prisma.tenure.count({ where: { positionId: { in: positionIds } } }),
    ]);
    return { active, total };
  },
};
