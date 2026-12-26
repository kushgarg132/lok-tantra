import { prisma } from "@/lib/db";
import { parseAssets } from "@/lib/data/accountability";
import { foldName } from "@/lib/data/name-search";
import { currentHolders, currentOfficeSelect } from "@/lib/data/office";
import { buildProvenance } from "@/lib/data/provenance";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import { freshness } from "@shared/freshness";
import type { GroupKind, GroupRow, GroupSort, GroupSortKey, GroupView } from "@/types/views/group";

// Group views (Story 12.8, CV-FR-15): a cabinet, one Office of every State, or MPs, as one table. Person.criminalCases is
// never read here (P6): declared cases appear on Person pages only.

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const SOURCE = { id: true, name: true, publisher: true, url: true, licence: true, permissionStatus: true } as const;

/** Last part of the catalogue keys (Story 9.1), in protocol order. */
const UNION_COUNCIL = ["prime-minister", "cabinet-minister", "minister-of-state-ic", "minister-of-state"];
const STATE_COUNCIL = ["chief-minister", "minister"];
const OFFICES: Record<string, { title: string; keys: string[] }> = {
  governor: { title: "Governors, Lieutenant Governors and Administrators", keys: ["governor", "lieutenant-governor", "administrator"] },
  "chief-minister": { title: "Chief Ministers", keys: ["chief-minister"] },
  speaker: { title: "Speakers of the Legislative Assemblies", keys: ["speaker"] },
  "chief-secretary": { title: "Chief Secretaries", keys: ["chief-secretary"] },
  "police-head": { title: "Heads of the State police", keys: ["police-head"] },
  "chief-justice": { title: "Chief Justices of the High Courts", keys: ["chief-justice"] },
};
const HOUSES: Record<string, string> = { "lok-sabha": "Members of the Lok Sabha", "rajya-sabha": "Members of the Rajya Sabha" };

/** A party's part of the URL. The feeds spell one party in several ways ("- Sharadchandra Pawar", "-SHARADCHANDRA PAWAR"). */
const partyId = (name: string) => foldName(name).split(/\s+/).join("-");

const compare = new Intl.Collator("en", { sensitivity: "base", numeric: true }).compare;
const VALUE: Record<GroupSortKey, (r: GroupRow) => string | number | null> = {
  name: (r) => r.holder?.person.name ?? null,
  party: (r) => r.holder?.party ?? null,
  constituency: (r) => r.place?.name ?? null,
  tenure: (r) => (r.holder ? -Date.parse(r.holder.startDate) : null), // the earlier the start, the longer in office
  assets: (r) => r.assets?.total ?? null,
  attendance: (r) => r.attendance?.percent ?? null,
};
/** Rows without the value come last in both directions; equal ones by name, so pages never overlap. */
function byKey(key: GroupSortKey, dir: 1 | -1) {
  const value = VALUE[key];
  const by = (a: string | number | null, b: string | number | null, d: number) =>
    a === b ? 0 : a === null ? 1 : b === null ? -1 : d * (typeof a === "number" ? a - (b as number) : compare(a, b as string));
  return (a: GroupRow, b: GroupRow) => by(value(a), value(b), dir) || by(VALUE.name(a), VALUE.name(b), 1) || compare(a.office.title, b.office.title) || compare(a.id, b.id);
}

type Query = { sort?: GroupSort; limit: number; offset: number };

/**
 * A page of a group. Null when the group is unknown or its State is hidden. `now` is the date asked about, `clock` the time
 * freshness is measured at (as in getOfficeView). A term without a Source is not shown, which does not make a seat vacant.
 */
export async function getGroup(kind: GroupKind, id: string, { sort, limit, offset }: Query, now = new Date(), clock = now): Promise<GroupView | null> {
  const s = await loadSuppressions(["Jurisdiction", "Position", "Institution", "Tenure", "Person", "PoliticalParty", "ActivityRecord"]);
  const isState = /^IN-[A-Z]{2}$/.test(id);
  const place = isState && (kind === "council" || kind === "mps")
    ? withSuppression(s, "Jurisdiction", await prisma.jurisdiction.findUnique({ where: { code: id }, select: { id: true, code: true, name: true } })) : null;
  if (isState && !place?.name) return null;

  const union = kind === "council" && id === "IN";
  const ranks = union ? UNION_COUNCIL : kind === "council" ? STATE_COUNCIL : [];
  const of = kind === "offices" && Object.hasOwn(OFFICES, id) ? OFFICES[id] : null;
  const house = kind === "mps" && Object.hasOwn(HOUSES, id);
  // A constituency closed by delimitation, or not yet made, has no seat.
  const open = { AND: [{ OR: [{ validFrom: null }, { validFrom: { lte: now } }] }, { OR: [{ validTo: null }, { validTo: { gt: now } }] }] };
  const seats = { seatNo: { not: null }, institution: { slug: { in: house ? [id] : Object.keys(HOUSES) } }, jurisdiction: open };
  const where = kind === "council" ? (union || place ? { catalogueKey: { in: ranks.map((r) => (union ? `union.${r}` : `state.${id}.${r}`)) } } : null)
    : kind === "offices" ? (of && { OR: of.keys.map((k) => ({ catalogueKey: { startsWith: id === "chief-justice" ? "hc." : "state.", endsWith: `.${k}` } })) })
    : kind === "mps" ? (house ? seats : place && { ...seats, OR: [{ jurisdictionId: place.id }, { jurisdiction: { parentId: place.id } }] })
    : seats;
  if (!where) return null;

  const base = currentOfficeSelect(now);
  const positions = withSuppression(s, "Position", await prisma.position.findMany({
    where,
    select: {
      ...base, seatNo: true,
      institution: { select: { ...base.institution.select, name: true } },
      jurisdiction: { select: { id: true, code: true, name: true, parent: { select: { id: true, name: true } } } },
      tenures: { ...base.tenures, select: { ...base.tenures.select, person: { select: {
        id: true, name: true, assets: true,
        activity: { where: { kind: "ATTENDANCE_PCT" }, orderBy: [{ legislature: "desc" }, { session: "desc" }],
          select: { id: true, legislature: true, value: true, sourceUpdatedAt: true, lastCheckedAt: true, source: { select: SOURCE } } },
      } } } },
    },
  })).filter((p) => p.title != null && !s.has("Institution", p.institution.id) && !(p.jurisdiction && s.has("Jurisdiction", p.jurisdiction.id)));

  const vacancySources = positions.flatMap((p) => p.vacancies.flatMap((v) => (v.sourceId ? [v.sourceId] : [])));
  const sources = new Map((vacancySources.length ? await prisma.source.findMany({ where: { id: { in: vacancySources } }, select: SOURCE }) : []).map((x) => [x.id, x]));

  const rank = new Map<string, number>(); // row id -> place in protocol order
  let rows = positions.flatMap((p): GroupRow[] => {
    const j = p.jurisdiction && withSuppression(s, "Jurisdiction", p.jurisdiction);
    const parent = j?.parent && withSuppression(s, "Jurisdiction", j.parent);
    const row = {
      office: { id: p.id, title: p.title.replace(/ \(seat \d+\)$/, "") }, // a Rajya Sabha seat number is a slot of ours (Story 8.3)
      place: j?.name && j.code !== "IN" ? { code: j.code, name: j.name, parent: parent?.name && parent.name !== "India" ? parent.name : null } : null,
    };
    const { holders, held } = currentHolders(s, p, now, clock);
    const v = p.vacancies[0];
    const out: GroupRow[] = holders.length ? holders.map((holder) => {
      // Field hides: a hidden `assets` is null here.
      const person = withSuppression(s, "Person", p.tenures.find((t) => t.person.id === holder.person.id)!.person);
      const assets = parseAssets(person?.assets, holder.person.id);
      const a = withSuppression(s, "ActivityRecord", person?.activity ?? [])[0];
      return { id: holder.tenureId, ...row, holder, vacancy: null,
        assets: assets && { total: assets.total, year: assets.affidavitYear, sourceUrl: assets.sourceUrl ?? null },
        attendance: a?.value == null ? null : { percent: Number(a.value), legislature: a.legislature, provenance: buildProvenance(a.source, a.sourceUpdatedAt, a.lastCheckedAt) } };
    }) : [{ id: p.id, ...row, holder: null, assets: null, attendance: null,
      vacancy: v && !held ? { since: ymd(v.startsOn), stale: freshness(p.layer, p.tier, v.lastCheckedAt, clock) !== "fresh",
        provenance: buildProvenance(v.sourceId ? sources.get(v.sourceId) ?? null : null, v.sourceUpdatedAt, v.lastCheckedAt, v.sourceUrl) } : null }];
    for (const r of out) rank.set(r.id, ranks.indexOf(p.catalogueKey?.split(".").pop() ?? ""));
    return out;
  });

  let title = union ? "Union Council of Ministers" : kind === "council" ? `Council of Ministers of ${place!.name}` : of ? of.title
    : kind === "mps" ? (house ? HOUSES[id] : `Members of Parliament from ${place!.name}`) : "";
  if (kind === "party") {
    rows = rows.filter((r) => r.holder?.party && partyId(r.holder.party) === id);
    const name = rows[0]?.holder?.party;
    if (!name || (await hiddenParties(s)).has(id)) return null;
    title = `${name} Members of Parliament`;
  }
  if (!rows.length) return null;

  const order: GroupView["order"] = kind === "council" ? "protocol" : kind === "offices" ? "place" : "name";
  const byName = byKey("name", 1);
  if (sort) rows.sort(byKey(sort.replace("-", "") as GroupSortKey, sort.startsWith("-") ? -1 : 1));
  else rows.sort(order === "protocol" ? (a, b) => rank.get(a.id)! - rank.get(b.id)! || byName(a, b) : order === "place" ? byKey("constituency", 1) : byName);
  return {
    kind, id, title, order, sort: sort ?? null,
    sortKeys: (Object.keys(VALUE) as GroupSortKey[])
      // One value for the whole group by definition: not worth a column or an order.
      .filter((k) => !(kind === "council" && k === "constituency") && !(kind === "party" && k === "party") && rows.some((r) => VALUE[k](r) !== null)),
    held: rows.filter((r) => r.holder).length, missing: kind === "council" ? rows.filter((r) => !r.holder && !r.vacancy).map((r) => r.office.title) : [],
    data: rows.slice(offset, offset + limit), total: rows.length, limit, offset,
  };
}

async function hiddenParties(s: Awaited<ReturnType<typeof loadSuppressions>>): Promise<Set<string>> {
  const ids = s.hidden("PoliticalParty");
  return new Set(ids.length ? (await prisma.politicalParty.findMany({ where: { id: { in: ids } }, select: { name: true } })).map((p) => partyId(p.name)) : []);
}

/** Parties with sitting MPs that a phrase names: the one of that name or abbreviation, else those whose name holds every word asked. */
export async function findParties(phrase: string, now = new Date()): Promise<{ id: string; name: string }[]> {
  const asked = foldName(phrase).split(/\s+/).filter((w) => w && w !== "party");
  if (!asked.length) return [];
  const s = await loadSuppressions(["PoliticalParty"]);
  const [terms, known, hidden] = await Promise.all([
    prisma.tenure.findMany({
      where: { partyName: { not: null }, startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }], position: { seatNo: { not: null } } },
      distinct: ["partyName"], select: { partyName: true },
    }),
    prisma.politicalParty.findMany({ select: { id: true, name: true, abbreviation: true } }),
    hiddenParties(s),
  ]);
  const parties = new Map<string, string>();
  for (const { partyName } of terms) if (partyName && !hidden.has(partyId(partyName)) && !parties.has(partyId(partyName))) parties.set(partyId(partyName), partyName);
  const all = Array.from(parties, ([id, name]) => ({ id, name }));
  const short = known.find((p) => p.abbreviation && foldName(p.abbreviation) === foldName(phrase));
  const exact = all.filter((p) => p.id === partyId(phrase) || (short && p.id === partyId(short.name)));
  return exact.length ? exact : all.filter((p) => { const has = p.id.split("-"); return asked.every((w) => has.includes(w)); }).sort((a, b) => compare(a.name, b.name));
}
