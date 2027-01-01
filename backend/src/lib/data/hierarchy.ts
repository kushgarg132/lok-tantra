import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { districtGate } from "@/lib/data/district-gate";
import { personSlug } from "@/lib/data/person";
import { photosOf } from "@/lib/data/photo";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import { BASES, type BasisId } from "@/data/hierarchy-links";
import type { CourtChief, CourtsView } from "@/types/views/courts";
import type { HierarchyNode, HierarchyView } from "@/types/views/hierarchy";

const MINISTRY = /^(?:Minister of State (?:\(Independent Charge\) of|in) the |Minister of (?!State\b)|(?=Ministry of |Department of ))(?:Ministry of |Department of )?(.+)$/;
/** The ministry a portfolio names: "Education" for "Minister of State in the Ministry of Education"; null for other duties. */
export const ministryOf = (portfolio: string): string | null => MINISTRY.exec(portfolio.trim())?.[1] ?? null;

/** The ministry a department belongs to (Allocation of Business Rules, 1961), where the department's own name does not say it. */
const MINISTRY_OF_DEPARTMENT: Record<string, string> = Object.fromEntries(Object.entries({
  "Agriculture and Farmers Welfare": ["Agricultural Research and Education"],
  "Chemicals and Fertilizers": ["Chemicals and Petrochemicals", "Fertilizers", "Pharmaceuticals"],
  "Commerce and Industry": ["Commerce", "Promotion of Industry and Internal Trade"],
  Communications: ["Posts", "Telecommunications"],
  "Consumer Affairs, Food and Public Distribution": ["Consumer Affairs", "Food and Public Distribution"],
  Defence: ["Defence Production", "Defence Research and Development", "Ex-Servicemen Welfare", "Military Affairs"],
  Education: ["Higher Education", "School Education and Literacy"],
  Finance: ["Economic Affairs", "Expenditure", "Financial Services", "Investment and Public Asset Management", "Public Enterprises", "Revenue"],
  "Fisheries, Animal Husbandry and Dairying": ["Animal Husbandry and Dairying", "Fisheries"],
  "Health and Family Welfare": ["Health Research"],
  "Home Affairs": ["Border Management", "Official Language", "Inter-State Council Secretariat"],
  "Housing and Urban Affairs": ["Capital Development", "Urban Development"],
  "Jal Shakti": ["Drinking Water and Sanitation", "Water Resources, River Development and Ganga Rejuvenation"],
  "Law and Justice": ["Justice", "Legal Affairs", "Legislative Department"],
  "Personnel, Public Grievances and Pensions": ["Administrative Reforms and Public Grievances", "Pension and Pensioners’ Welfare", "Personnel and Training"],
  Planning: ["NITI Aayog"],
  "Rural Development": ["Land Resources"],
  "Science and Technology": ["Biotechnology", "Scientific and Industrial Research"],
  "Social Justice and Empowerment": ["Empowerment of Persons with Disabilities"],
  "Youth Affairs and Sports": ["Sports", "Youth Affairs"],
}).flatMap(([ministry, departments]) => departments.map((d) => [d, ministry])));
/** "Finance" for "Department of Revenue"; a note in brackets ("additional charge") is not part of the name. */
export const ministryOfDepartment = (department: string): string => {
  const name = department.replace(/ \([^()]*\)$/, "").replace(/^(?:Ministry|Department) of /, "");
  return MINISTRY_OF_DEPARTMENT[name] ?? name;
};

type Up = HierarchyNode["up"];
type Holder = Pick<HierarchyNode, "name" | "slug" | "photo" | "since" | "sourceUrl" | "ministries"> & { tenureId: string; portfolios: string[] };
type Office = { key: string; title: string; holders: Holder[]; place: { code: string; name: string } | null };
const NOBODY = { name: null, slug: null, photo: null, since: null, sourceUrl: null, ministries: [] };

/** The Offices with these catalogue keys and their holders today. A hidden person leaves the term without its name, date and link. */
async function officesOf(keys: string[], now: Date, more: Prisma.PositionWhereInput[] = []): Promise<Map<string, Office>> {
  const s = await loadSuppressions(["Institution", "Position", "Tenure", "Person", "Jurisdiction"]);
  const current = { startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }] };
  const positions = withSuppression(s, "Position", await prisma.position.findMany({
    where: { OR: [{ catalogueKey: { in: keys } }, ...more] },
    select: {
      id: true, catalogueKey: true, title: true, institutionId: true, jurisdiction: { select: { id: true, code: true, name: true } },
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
  const placeOf = (j?: { id: string; code: string; name: string } | null) => { const shown = j && withSuppression(s, "Jurisdiction", j); return shown ? { code: shown.code, name: shown.name } : null; };
  return new Map(positions.map((p) => [p.catalogueKey!, {
    key: p.catalogueKey!, title: p.title, place: placeOf(p.jurisdiction),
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

/** Every judge of the Supreme Court but the Chief Justice, who has the card above them. */
const supremeCourtBench = (offices: Map<string, Office>): HierarchyNode[] => {
  const chief = offices.get("union.chief-justice")?.holders[0]?.slug;
  return holdersOf(offices, "union.supreme-court-judge").filter((h) => h.name && h.slug !== chief)
    .map((h) => node(h.tenureId, offices.get("union.supreme-court-judge")!.title, h, [{ id: "supreme-court", link: "same-court", basis: "supreme-court-bench" }]));
};

const HEADS = ["governor", "lieutenant-governor", "administrator"] as const;
const headBasis = (key: string): BasisId => (key.endsWith(".governor") ? "governor" : "administrator");

/** `all`: also the Secretaries, the Supreme Court's judges and the head of every State and Union Territory. */
async function unionChart(now: Date, all: boolean): Promise<HierarchyView> {
  const offices = await officesOf(["union.president", "union.prime-minister", "union.cabinet-secretary", ...MINISTERS, ...Object.keys(APPOINTED), ...(all ? ["union.secretary", "union.supreme-court-judge"] : [])], now,
    all ? HEADS.map((h) => ({ catalogueKey: { startsWith: "state.", endsWith: `.${h}` } })) : []);
  const heads = Array.from(offices.values()).filter((o) => all && o.key.startsWith("state.") && o.place).sort((a, b) => a.place!.name.localeCompare(b.place!.name, "en"));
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
  // A Secretary stands under the minister who heads the ministry. The Prime Minister holds every portfolio given to nobody else.
  const secretaryUp = (h: Holder): Up => {
    const above = new Set(h.portfolios.map((p) => (p.startsWith("Cabinet Secretariat") && offices.has("union.cabinet-secretary") ? "cabinet-secretary" : head.get(ministryOfDepartment(p)) ?? "pm")));
    return Array.from(above.size ? above : ["pm"]).map((id) => id === "cabinet-secretary" ? { id, link: "under-cabinet-secretary", basis: "cabinet-secretary" } : { id, link: "department-secretary", basis: "secretary" });
  };
  return {
    chart: all ? "india" : "union", title: all ? "All India" : "Union government",
    nodes: [
      ...single(offices, "union.president", "president", []),
      ...single(offices, "union.prime-minister", "pm", president("pm")),
      ...MINISTERS.flatMap((key) => holdersOf(offices, key).map((h) => node(h.tenureId, offices.get(key)!.title, h, upOf(h, key)))),
      ...single(offices, "union.cabinet-secretary", "cabinet-secretary", [{ id: "pm", link: "under-pm", basis: "cabinet-secretary" }]),
      // A Secretary whose name is hidden has nothing left to show.
      ...(all ? holdersOf(offices, "union.secretary") : []).filter((h) => h.name).map((h) => ({ ...node(h.tenureId, offices.get("union.secretary")!.title, h, secretaryUp(h)), ministries: h.portfolios })),
      ...Object.entries(APPOINTED).flatMap(([key, id]) => single(offices, key, id, president(id))),
      ...(all ? supremeCourtBench(offices) : []),
      ...heads.map((o) => ({ ...node(o.key, o.title, o.holders[0], [{ id: "president", link: "state-head", basis: headBasis(o.key) }]), place: o.place! })),
    ],
  };
}

const HIGH_COURTS: Prisma.PositionWhereInput[] = [{ catalogueKey: { startsWith: "hc." } }];
async function courtsChart(judges: boolean, now: Date): Promise<HierarchyView> {
  const offices = dropFormerChiefs(await officesOf(["union.chief-justice", ...(judges ? ["union.supreme-court-judge"] : [])], now, HIGH_COURTS));
  const courts = Array.from(offices.keys()).filter((k) => /^hc\.[^.]+\.chief-justice$/.test(k)).map((k) => k.split(".")[1])
    .sort((a, b) => a.localeCompare(b, "en"));
  return {
    chart: "courts", title: "Courts",
    nodes: [
      ...single(offices, "union.chief-justice", "supreme-court", []),
      ...(judges ? supremeCourtBench(offices) : []),
      ...courts.flatMap((c) => single(offices, `hc.${c}.chief-justice`, `hc.${c}`, [{ id: "supreme-court", link: "appeals", basis: "appeals" }])),
      // A judge whose name is hidden has nothing left to show.
      ...(judges ? courts.flatMap((c) => holdersOf(offices, `hc.${c}.judges`).filter((h) => h.name)
        .map((h) => node(h.tenureId, offices.get(`hc.${c}.judges`)!.title, h, [{ id: `hc.${c}`, link: "same-court", basis: "high-court" }]))) : []),
    ],
  };
}

/** Who is under whom in the Union government or the courts, with the reason for each line. `judges` adds the other judges of the courts. */
export const getHierarchy = (chart: "union" | "courts" | "india", judges: boolean, now = new Date()): Promise<HierarchyView> =>
  chart === "courts" ? courtsChart(judges, now) : unionChart(now, chart === "india");

/** A State's or Union Territory's Governor, Chief Minister, ministers, chief officers and Districts; null when the code is no State. */
export async function getStateHierarchy(code: string, now = new Date()): Promise<HierarchyView | null> {
  const place = withSuppression(await loadSuppressions(["Jurisdiction"]), "Jurisdiction",
    await prisma.jurisdiction.findUnique({ where: { code }, select: { id: true, name: true, kind: true } }));
  if (place?.kind !== "STATE") return null;
  const key = (k: string) => `state.${code}.${k}`;
  const offices = await officesOf(["union.president", ...[...HEADS, "chief-minister", "minister", "chief-secretary", "police-head"].map(key)], now,
    [{ layer: "DISTRICT", jurisdiction: { parentId: place.id, validTo: null } }]);
  const head = HEADS.find((k) => offices.has(key(k))) ?? "governor";
  const own = (b: "chief-minister" | "state-council"): BasisId => (`${b}-${code}` in BASES ? `${b}-${code}` as BasisId : b);
  const cm = own("chief-minister");
  // No law puts the Districts under the Chief Secretary, so every officer hangs from the head of the government.
  const officers: BasisId = head === "governor" ? "state-officers" : "administrator";
  const gated = (await districtGate([{ layer: "DISTRICT", jurisdiction: { parentId: place.id } }]))({ layer: "DISTRICT", jurisdiction: { parentId: place.id } });
  const ofDistricts = (role: string) => Array.from(offices.values()).filter((o) => o.key.startsWith("district.") && o.key.endsWith(`.${role}`) && o.place)
    .sort((a, b) => a.place!.name.localeCompare(b.place!.name, "en"));
  // A District keeps its card without a name; its police head and judge appear once somebody is on record.
  const named = (role: string) => (gated ? [] : ofDistricts(role).filter((o) => o.holders[0]?.name));
  const byPresident = code === "IN-DL" || code === "IN-PY";
  return {
    chart: "state", title: place.name, ...(gated ? { districtsGated: true } : {}),
    nodes: [
      ...single(offices, "union.president", "president", []),
      ...single(offices, key(head), "governor", president(head === "governor" ? "governor" : "administrator")),
      ...single(offices, key("chief-minister"), "chief-minister", byPresident ? president(cm)
        : [{ id: "governor", link: head === "governor" ? "appointed-governor" : "appointed-lt-governor", basis: cm }]),
      ...holdersOf(offices, key("minister")).map((h) => node(h.tenureId, offices.get(key("minister"))!.title, h, [{ id: "chief-minister", link: "council-cm", basis: own("state-council") }])),
      ...single(offices, key("chief-secretary"), "chief-secretary", [{ id: "governor", link: "state-officer", basis: officers }]),
      ...single(offices, key("police-head"), "police-head", [{ id: "governor", link: "state-officer", basis: officers }]),
      ...ofDistricts("collector").map((o) => ({ ...node(o.key, o.title, gated ? undefined : o.holders[0], [{ id: "governor", link: "district-head", basis: officers }]), place: o.place!, ...(gated && o.holders[0]?.name ? { withheld: true } : {}) })),
      ...named("police-head").map((o) => ({ ...node(o.key, o.title, o.holders[0], [offices.has(key("police-head")) ? { id: "police-head", link: "state-police", basis: officers } : { id: "governor", link: "state-officer", basis: officers }]), place: o.place! })),
      ...named("principal-judge").map((o) => ({ ...node(o.key, o.title, o.holders[0], [{ id: "governor", link: "district-judge", basis: head === "governor" ? "district-judges" : "administrator" }]), place: o.place! })),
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
  const offices = dropFormerChiefs(await officesOf(["union.chief-justice"], now, HIGH_COURTS));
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
