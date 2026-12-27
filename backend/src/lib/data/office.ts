import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { districtGate, NOT_DISTRICT_OFFICE } from "@/lib/data/district-gate";
import { foldName } from "@/lib/data/name-search";
import { personSlug } from "@/lib/data/person";
import { parseStatements } from "@/lib/data/power-statements";
import { buildProvenance } from "@/lib/data/provenance";
import { loadSuppressions, withSuppression, type Suppressions } from "@/lib/data/suppression";
import { isActiveOn, resolveOfficeState, windowState } from "@/lib/data/tenure-rules";
import { freshness } from "@shared/freshness";
import type { PositionLayer, PositionTier } from "@/types/provenance";
import type { OfficeHolder, OfficeView } from "@/types/views/office";

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const SOURCE = { id: true, name: true, publisher: true, url: true, licence: true, permissionStatus: true } as const;
/** Ended terms listed at most; the rest is counted as `pastTruncated` (a court's judges since 1950 run to thousands). */
export const PAST_LIMIT = 200;

/** What `officeHolders` reads of a Tenure. */
export const HOLDER_SELECT = {
  id: true, startDate: true, endDate: true, startDateApproximate: true, partyName: true,
  sourceUpdatedAt: true, lastCheckedAt: true, sourceUrl: true, source: { select: SOURCE },
  person: { select: { id: true, name: true } },
} as const;
type HolderRow = Prisma.TenureGetPayload<{ select: typeof HOLDER_SELECT }> & { portfolios?: { ministry: string }[] };

/** Terms of one Office as holders, without the hidden ones; `s` must hold Tenure and Person. `current`: in office on the date asked about; `clock`: when freshness is measured. */
export const officeHolders = (s: Suppressions, rows: HolderRow[], { layer, tier }: { layer: PositionLayer; tier: PositionTier }, clock: Date, current: boolean): OfficeHolder[] =>
  withSuppression(s, "Tenure", rows).flatMap((t) => {
    // A hidden holder drops the term: the hidden Fact is who held it.
    const person = withSuppression(s, "Person", t.person);
    if (!person || person.name == null) return [];
    // A term that has ended by the clock no longer goes out of date.
    const age = current && !(t.endDate && t.endDate <= clock) ? freshness(layer, tier, t.lastCheckedAt, clock) : "fresh";
    if (age === "hidden") return []; // an expired District check is not shown as held (Story 8.14)
    return [{
      tenureId: t.id, person: { id: person.id, name: person.name, slug: personSlug(person.id, person.name) },
      party: t.partyName, startDate: ymd(t.startDate), startDateApproximate: t.startDateApproximate,
      endDate: t.endDate ? ymd(t.endDate) : null,
      portfolios: current ? Array.from(new Set((t.portfolios ?? []).map((p) => p.ministry))) : [],
      stale: age === "flagged", // an ended term does not go out of date
      provenance: buildProvenance(t.source, t.sourceUpdatedAt, t.lastCheckedAt, t.sourceUrl),
    }];
  });

/** What `currentHolders` reads of a Position, with the terms that contain `now` (both ends inclusive, as tenure-rules) and the open Vacancy. */
export const currentOfficeSelect = (now: Date) => {
  const active = { startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }] };
  return {
    id: true, title: true, layer: true, tier: true, multiHolder: true, catalogueKey: true,
    institution: { select: { id: true, establishedOn: true, abolishedOn: true } },
    vacancies: {
      where: { startsOn: { lte: now }, OR: [{ endsOn: null }, { endsOn: { gt: now } }] }, orderBy: { startsOn: "desc" }, take: 1,
      select: { startsOn: true, sourceId: true, sourceUpdatedAt: true, lastCheckedAt: true, sourceUrl: true },
    },
    tenures: {
      where: active, orderBy: [{ startDate: "desc" }, { person: { name: "asc" } }, { id: "asc" }],
      select: { ...HOLDER_SELECT, positionId: true, portfolios: { where: active, orderBy: { ministry: "asc" }, select: { ministry: true } } },
    },
  } satisfies Prisma.PositionSelect;
};
type CurrentOffice = Prisma.PositionGetPayload<{ select: ReturnType<typeof currentOfficeSelect> }>;

/**
 * Who holds an Office on `now`, with a Source (Stories 9.12, 12.8). `held`: someone is on record, shown or not, so an open
 * Vacancy row does not count. `s` must hold Tenure and Person.
 */
export function currentHolders(s: Suppressions, p: CurrentOffice, now: Date, clock: Date): { holders: OfficeHolder[]; held: boolean } {
  const visible = p.tenures.filter((t) => !s.has("Tenure", t.id) && !s.has("Person", t.person.id));
  const { tenure } = resolveOfficeState(visible, p.id, now, p.institution);
  // Many holders: each Person once, with the latest term (a minister whose term was closed and reopened on one day).
  const held = !p.multiHolder ? (tenure ? [tenure] : []) : windowState(p.institution, now) ? []
    : visible.filter((t, i) => isActiveOn(t, now) && visible.findIndex((x) => x.person.id === t.person.id) === i);
  return { holders: officeHolders(s, held, p, clock, true).filter((h) => h.provenance), held: held.length > 0 };
}

/**
 * One Office (Story 9.11): its powers and Constitutional Citation, who holds it today (every holder of a multi-holder
 * Office), else an open Vacancy, and past holders with their Sources. Seat Positions (Story 8.3) are Offices too: the
 * Person page links every term. `now` is the date asked about, `clock` the time freshness is measured at. Null when unknown or hidden, or a seat whose constituency is hidden.
 */
export async function getOfficeView(id: string, now = new Date(), clock = now): Promise<OfficeView | null> {
  const s = await loadSuppressions(["Position", "Institution", "Jurisdiction", "Tenure", "Person"]);
  const position = withSuppression(s, "Position", await prisma.position.findUnique({
    where: { id },
    select: {
      id: true, title: true, layer: true, tier: true, seatNo: true, historyFrom: true, multiHolder: true,
      constitutionalBasis: true, powerStatements: true, appointedBy: true, removableBy: true,
      institution: { select: { id: true, slug: true, name: true, constitutionalBasis: true, powerStatements: true } },
      jurisdiction: { select: { id: true, code: true, name: true, parentId: true } },
      vacancies: {
        where: { startsOn: { lte: now }, OR: [{ endsOn: null }, { endsOn: { gt: now } }] }, orderBy: { startsOn: "desc" }, take: 1,
        select: { id: true, startsOn: true, sourceId: true, sourceUpdatedAt: true, lastCheckedAt: true, sourceUrl: true },
      },
    },
  }));
  if (!position || position.title == null || position.layer == null || position.tier == null) return null;
  const inst = withSuppression(s, "Institution", position.institution);
  if (!inst || inst.name == null) return null;
  const place = position.jurisdiction ? withSuppression(s, "Jurisdiction", position.jurisdiction) : null;
  // As on the place page: a hidden constituency takes its seat with it, and a hidden District its Offices.
  if ((position.seatNo != null || position.layer === "DISTRICT") && !place) return null;
  const gated = (await districtGate([position]))(position); // Story 11.3: "not available" until the State's sample passes

  const order = [{ startDate: "desc" as const }, { id: "asc" as const }];
  const [currentRows, pastRows] = gated ? [[], []] : await Promise.all([
    prisma.tenure.findMany({
      where: { positionId: position.id, startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gt: now } }] },
      orderBy: order,
      select: { ...HOLDER_SELECT, portfolios: {
        where: { startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gt: now } }] }, orderBy: { ministry: "asc" }, select: { ministry: true },
      } },
    }),
    prisma.tenure.findMany({ where: { positionId: position.id, endDate: { lte: now } }, orderBy: order, take: PAST_LIMIT + 1, select: HOLDER_SELECT }),
  ]);

  const layer = position.layer, tier = position.tier;
  const current = officeHolders(s, currentRows, { layer, tier }, clock, true);

  const last = current.length || gated ? undefined : (position.vacancies ?? [])[0];
  const open = last && freshness(layer, tier, last.lastCheckedAt, clock) !== "hidden" ? last : undefined; // an expired District check shows nothing
  const vacancySource = open?.sourceId
    ? await prisma.source.findUnique({ where: { id: open.sourceId }, select: SOURCE }) : null;

  // An Office's own field wins; a field an admin hid on the Office is not filled from its Institution.
  const ownPowers = parseStatements(position.powerStatements, position.id);
  const useInstitution = !ownPowers.length && !s.has("Position", position.id, "powerStatements");
  const ownCitation = position.constitutionalBasis?.trim() || null;
  return {
    id: position.id,
    title: position.title.replace(/ \(seat \d+\)$/, ""), // a Rajya Sabha seat number is a slot of ours, not a fact (Story 8.3)
    institution: { name: inst.name, slug: inst.slug },
    jurisdiction: place ? { code: place.code, name: place.name } : null,
    layer, tier, multiHolder: position.multiHolder,
    citation: ownCitation ?? (s.has("Position", position.id, "constitutionalBasis") ? null : inst.constitutionalBasis?.trim() || null),
    powers: useInstitution ? parseStatements(inst.powerStatements, inst.id) : ownPowers,
    powersOf: useInstitution ? "institution" : "office",
    appointedBy: position.appointedBy, removableBy: position.removableBy,
    current,
    vacancy: open ? {
      since: ymd(open.startsOn), stale: freshness(layer, tier, open.lastCheckedAt, clock) !== "fresh",
      provenance: buildProvenance(vacancySource, open.sourceUpdatedAt, open.lastCheckedAt, open.sourceUrl),
    } : null,
    past: officeHolders(s, pastRows.slice(0, PAST_LIMIT), { layer, tier }, clock, false),
    pastTruncated: pastRows.length > PAST_LIMIT,
    historyFrom: position.historyFrom,
  };
}

/**
 * Ids a card about this Office depends on (Story 12.7): the Office, its Institution and place, and its terms on `on` with
 * who held them. Hidden rows are included on purpose, so an Unhide refreshes the card too; never send these to a client.
 */
export async function officeRefs(id: string, on: Date): Promise<string[]> {
  const p = await prisma.position.findUnique({
    where: { id },
    select: {
      id: true, institutionId: true, jurisdictionId: true,
      tenures: { where: { startDate: { lte: on }, OR: [{ endDate: null }, { endDate: { gt: on } }] }, select: { id: true, personId: true } },
    },
  });
  return p ? [p.id, p.institutionId, p.jurisdictionId, ...p.tenures.flatMap((t) => [t.id, t.personId])].filter((x): x is string => !!x) : [];
}

// ── Office by name (Story 12.2) ─────────────────────────────────────────────────
// A phrase names an Office when both reduce to the same set of words, in any order: "Bihar's CM" and "Chief Minister of
// Bihar" are {chief, minister, bihar}. A word of the phrase no title has is no match ("first Prime Minister of India", "PM of
// Nepal"). A phrase that leaves words of a title out ("Chief Minister") is never guessed: its Offices are choices (12.6).

const FILLER = new Set("the of in for and is to india indian state legislative assembly current present incumbent today now".split(" "));
const SHORT: Record<string, string> = {
  cm: "chief minister", pm: "prime minister", lg: "lieutenant governor", lt: "lieutenant", vp: "vice president", hc: "high court",
  dgp: "director general police", cji: "chief justice", cec: "chief election commissioner", cag: "comptroller auditor general",
  cic: "chief information commissioner", cvc: "central vigilance commissioner", rbi: "reserve bank", lop: "leader opposition",
  upsc: "union public service commission", nhrc: "national human rights commission",
};

/** The words that identify an Office. `places` maps a State's short code ("up") to its name. */
export function officeWords(phrase: string, places: Record<string, string> = {}): string {
  const words = foldName(phrase.replace(/['’]s\b/g, "")).replace(/[?!।]/g, " ")
    .replace(/\bvidhan sabha\b/g, " ").replace(/\bsupreme court\b/g, " ").replace(/\bj k\b/g, "jammu kashmir")
    .split(/\s+/).filter((w) => w && !FILLER.has(w))
    .flatMap((w) => (SHORT[w] ?? places[w] ?? w).split(" ")).filter((w) => !FILLER.has(w));
  return Array.from(new Set(words)).sort().join(" ");
}

/** Enough for one Office in every State and Union Territory. */
const MAX_CHOICES = 40;
type OfficeHit = { id: string; title: string };
/**
 * The one single-holder Office a phrase names, else the Offices it may mean, by title. Hidden ones, seats and
 * multi-holder Offices are not matched. Two Offices with one title are neither: asking again could not tell them apart.
 */
export async function findOffice(phrase: string): Promise<{ office: OfficeHit | null; choices: OfficeHit[] }> {
  const none = { office: null, choices: [] };
  if (!officeWords(phrase)) return none;
  const s = await loadSuppressions(["Position", "Jurisdiction", "Institution"]);
  const rows = withSuppression(s, "Position", await prisma.position.findMany({
    where: { seatNo: null, multiHolder: false, ...NOT_DISTRICT_OFFICE },
    select: { id: true, title: true, institution: { select: { id: true, name: true } }, jurisdiction: { select: { id: true, code: true, name: true, aliases: { select: { name: true } } } } },
  })).filter((p) => !p.institution || withSuppression(s, "Institution", p.institution)?.name != null); // getOfficeView shows none of a hidden Institution
  const places: Record<string, string> = {};
  let text = ` ${foldName(phrase.replace(/['’]s\b/g, "").replace(/[?!।]/g, " "))} `;
  for (const { jurisdiction } of rows) {
    const j = jurisdiction && withSuppression(s, "Jurisdiction", jurisdiction);
    if (!j?.code || !j.name || j.code === "IN") continue;
    const name = foldName(j.name);
    places[j.code.slice(3).toLowerCase()] = name; // IN-UP: "up"
    for (const a of j.aliases ?? []) text = text.replace(` ${foldName(a.name)} `, ` ${name} `);
  }
  const want = officeWords(text, places);
  if (!want) return none;
  const titled = rows.flatMap((p) => (p.title == null ? [] : [{ id: p.id, title: p.title, words: officeWords(p.title) }]));
  const pick = ({ id, title }: OfficeHit) => ({ id, title });
  const exact = titled.filter((p) => p.words === want);
  if (exact.length) return exact.length === 1 ? { office: pick(exact[0]), choices: [] } : none;
  const asked = want.split(" ");
  const placeWords = new Set(Object.values(places).flatMap((n) => n.split(" ")));
  if (asked.every((w) => placeWords.has(w))) return none; // a place, not an Office
  const loose = titled.filter((p) => { const has = new Set(p.words.split(" ")); return asked.every((w) => has.has(w)) && has.has("deputy") === asked.includes("deputy"); });
  // "chief" alone would list a hundred.
  return { office: null, choices: loose.length > MAX_CHOICES ? [] : loose.map(pick).sort((a, b) => a.title.localeCompare(b.title)) };
}
