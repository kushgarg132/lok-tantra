import { prisma } from "@/lib/db";
import { personSlug } from "@/lib/data/person";
import { photosOf } from "@/lib/data/photo";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import { BASES, type BasisId } from "@/data/hierarchy-links";
import type { CourtChief, CourtsView } from "@/types/views/courts";
import type { HierarchyNode, HierarchyView } from "@/types/views/hierarchy";

const MINISTRY = /^(?:Minister of State (?:\(Independent Charge\) of|in) the |Minister of (?!State\b)|(?=Ministry of |Department of ))(?:Ministry of |Department of )?(.+)$/;
/** The ministry a portfolio names: "Education" for "Minister of State in the Ministry of Education"; null for other duties. */
export const ministryOf = (portfolio: string): string | null => MINISTRY.exec(portfolio.trim())?.[1] ?? null;

type Up = HierarchyNode["up"];
type Holder = Pick<HierarchyNode, "name" | "slug" | "photo" | "since" | "sourceUrl" | "ministries"> & { tenureId: string; portfolios: string[] };
type Office = { key: string; title: string; holders: Holder[] };
const NOBODY = { name: null, slug: null, photo: null, since: null, sourceUrl: null, ministries: [] };

/** The Offices with these catalogue keys and their holders today. A hidden person leaves the term without its name, date and link. */
async function officesOf(keys: string[], now: Date, prefix?: string): Promise<Map<string, Office>> {
  const s = await loadSuppressions(["Institution", "Position", "Tenure", "Person"]);
  const current = { startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }] };
  const positions = withSuppression(s, "Position", await prisma.position.findMany({
    where: { OR: [{ catalogueKey: { in: keys } }, ...(prefix ? [{ catalogueKey: { startsWith: prefix } }] : [])] },
    select: {
      id: true, catalogueKey: true, title: true, institutionId: true,
      tenures: {
        where: current, orderBy: [{ startDate: "desc" }, { id: "asc" }],
        select: {
          id: true, startDate: true, sourceUrl: true, source: { select: { url: true } }, person: { select: { id: true, name: true, photoUrl: true } },
          portfolios: { where: current, orderBy: { ministry: "asc" }, select: { ministry: true } },
        },
      },
    },
  })).filter((p) => !s.has("Institution", p.institutionId));
  const photos = await photosOf(withSuppression(s, "Person", positions.flatMap((p) => p.tenures.map((t) => t.person))));
  return new Map(positions.map((p) => [p.catalogueKey!, {
    key: p.catalogueKey!, title: p.title,
    holders: withSuppression(s, "Tenure", p.tenures).map((t): Holder => {
      const person = withSuppression(s, "Person", t.person);
      const portfolios = t.portfolios.map((x) => x.ministry);
      return {
        ...NOBODY, tenureId: t.id, portfolios, ministries: Array.from(new Set(portfolios.map((x) => ministryOf(x) ?? x))),
        ...(person && {
          name: person.name, slug: personSlug(person.id, person.name), photo: photos.get(person.id) ?? null,
          since: t.startDate.toISOString().slice(0, 10), sourceUrl: t.sourceUrl ?? t.source?.url ?? null,
        }),
      };
    }),
  }]));
}

const node = (id: string, office: string, h: Holder | undefined, up: Up): HierarchyNode => {
  const { name, slug, photo, ministries, since, sourceUrl } = h ?? NOBODY;
  return { id, office, name, slug, photo, ministries, since, sourceUrl, up };
};
/** An office of one: its card stays when nobody is on record. */
const single = (offices: Map<string, Office>, key: string, id: string, up: Up): HierarchyNode[] => {
  const o = offices.get(key);
  return o ? [node(id, o.title, o.holders[0], up)] : [];
};
const byName = (a: Holder, b: Holder) => (a.name ?? "\uffff").localeCompare(b.name ?? "\uffff", "en");
const holdersOf = (offices: Map<string, Office>, key: string) => [...(offices.get(key)?.holders ?? [])].sort(byName);

const APPOINTED = { "union.chief-justice": "supreme-court", "union.attorney-general": "attorney-general", "union.cag": "cag", "union.chief-election-commissioner": "eci", "union.upsc-chairman": "upsc" } as const;
const MINISTERS = ["union.cabinet-minister", "union.minister-of-state-ic", "union.minister-of-state"] as const;
const president = (basis: BasisId): Up => [{ id: "president", link: "appointed-president", basis }];

async function unionChart(now: Date): Promise<HierarchyView> {
  const offices = await officesOf(["union.president", "union.prime-minister", ...MINISTERS, ...Object.keys(APPOINTED)], now);
  // Who heads each ministry. The Prime Minister holds some himself; a Cabinet Minister or one with Independent Charge heads the rest.
  const head = new Map<string, string>([["Prime Minister's Office", "pm"]]);
  for (const [key, id] of [["union.prime-minister", "pm"], ["union.cabinet-minister", null], ["union.minister-of-state-ic", null]] as const) {
    for (const h of offices.get(key)?.holders ?? []) for (const p of h.portfolios) {
      const m = ministryOf(p);
      if (m && !/^Minister of State in /.test(p)) head.set(m, id ?? h.tenureId);
    }
  }
  const council: Up[number] = { id: "pm", link: "council-pm", basis: "council" };
  const upOf = (h: Holder, key: (typeof MINISTERS)[number]): Up => {
    const up: Up = key === "union.minister-of-state" ? [] : [council];
    for (const p of h.portfolios) {
      const above = /^Minister of State in /.test(p) ? head.get(ministryOf(p) ?? "") : undefined;
      if (above && above !== h.tenureId && !up.some((u) => u.id === above)) up.push({ id: above, link: "same-ministry", basis: "ministry" });
    }
    return up.length ? up : [council];
  };
  return {
    chart: "union", title: "Union government",
    nodes: [
      ...single(offices, "union.president", "president", []),
      ...single(offices, "union.prime-minister", "pm", president("pm")),
      ...MINISTERS.flatMap((key) => holdersOf(offices, key).map((h) => node(h.tenureId, offices.get(key)!.title, h, upOf(h, key)))),
      ...Object.entries(APPOINTED).flatMap(([key, id]) => single(offices, key, id, president(id))),
    ],
  };
}

async function courtsChart(judges: boolean, now: Date): Promise<HierarchyView> {
  const offices = dropFormerChiefs(await officesOf(["union.chief-justice"], now, "hc."));
  const courts = Array.from(offices.keys()).filter((k) => /^hc\.[^.]+\.chief-justice$/.test(k)).map((k) => k.split(".")[1])
    .sort((a, b) => a.localeCompare(b, "en"));
  return {
    chart: "courts", title: "Courts",
    nodes: [
      ...single(offices, "union.chief-justice", "supreme-court", []),
      ...courts.flatMap((c) => single(offices, `hc.${c}.chief-justice`, `hc.${c}`, [{ id: "supreme-court", link: "appeals", basis: "appeals" }])),
      // A judge whose name is hidden has nothing left to show.
      ...(judges ? courts.flatMap((c) => holdersOf(offices, `hc.${c}.judges`).filter((h) => h.name)
        .map((h) => node(h.tenureId, offices.get(`hc.${c}.judges`)!.title, h, [{ id: `hc.${c}`, link: "same-court", basis: "high-court" }]))) : []),
    ],
  };
}

/** Who is under whom in the Union government or the courts, with the reason for each line. `judges` adds High Court judges. */
export const getHierarchy = (chart: "union" | "courts", judges: boolean, now = new Date()): Promise<HierarchyView> =>
  chart === "union" ? unionChart(now) : courtsChart(judges, now);

/** A State's or Union Territory's Governor, Chief Minister and ministers; null when the code is no State. */
export async function getStateHierarchy(code: string, now = new Date()): Promise<HierarchyView | null> {
  const place = withSuppression(await loadSuppressions(["Jurisdiction"]), "Jurisdiction",
    await prisma.jurisdiction.findUnique({ where: { code }, select: { id: true, name: true, kind: true } }));
  if (place?.kind !== "STATE") return null;
  const key = (k: string) => `state.${code}.${k}`;
  const HEADS = ["governor", "lieutenant-governor", "administrator"];
  const offices = await officesOf(["union.president", ...[...HEADS, "chief-minister", "minister"].map(key)], now);
  const head = HEADS.find((k) => offices.has(key(k))) ?? "governor";
  const own = (b: "chief-minister" | "state-council"): BasisId => (`${b}-${code}` in BASES ? `${b}-${code}` as BasisId : b);
  const cm = own("chief-minister");
  const byPresident = code === "IN-DL" || code === "IN-PY";
  return {
    chart: "state", title: place.name,
    nodes: [
      ...single(offices, "union.president", "president", []),
      ...single(offices, key(head), "governor", president(head === "governor" ? "governor" : "administrator")),
      ...single(offices, key("chief-minister"), "chief-minister", byPresident ? president(cm)
        : [{ id: "governor", link: head === "governor" ? "appointed-governor" : "appointed-lt-governor", basis: cm }]),
      ...holdersOf(offices, key("minister")).map((h) => node(h.tenureId, offices.get(key("minister"))!.title, h, [{ id: "chief-minister", link: "council-cm", basis: own("state-council") }])),
    ],
  };
}

/** An Acting Chief Justice does not close the old term (docs/etl-pipelines.md), so a Chief Justice who is no longer among the court's judges has left.
 *  Allahabad's list of judges never has its Chief Justice. */
function dropFormerChiefs(offices: Map<string, Office>) {
  for (const [key, office] of Array.from(offices)) {
    const judges = key.startsWith("hc.") && key.endsWith(".chief-justice") && key !== "hc.allahabad.chief-justice" ? offices.get(key.replace("chief-justice", "judges"))?.holders ?? [] : [];
    if (judges.length) office.holders = office.holders.filter((h) => judges.some((j) => j.slug === h.slug));
  }
  return offices;
}

/** Who heads the Supreme Court and each High Court, and how many judges each has on record. No other judge is named. */
export async function getCourtsView(now = new Date()): Promise<CourtsView> {
  const offices = dropFormerChiefs(await officesOf(["union.chief-justice"], now, "hc."));
  const chief = (key: string): CourtChief | null => {
    const h = offices.get(key)?.holders[0];
    return h?.name && h.since ? { name: h.name, photo: h.photo, since: h.since, sourceUrl: h.sourceUrl } : null;
  };
  return {
    supreme: chief("union.chief-justice"),
    high: Array.from(offices.keys()).filter((k) => /^hc\.[^.]+\.chief-justice$/.test(k)).sort().map((k) => {
      const key = k.slice(0, -".chief-justice".length);
      return { key, chief: chief(k), judges: offices.get(`${key}.judges`)?.holders.length || null };
    }),
  };
}
