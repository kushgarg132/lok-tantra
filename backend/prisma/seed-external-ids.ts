import "@/env";
import { prisma } from "@/lib/db";
import { OFFICE_QIDS } from "@/lib/updater/adapters/wikidata-offices";

// Story 5.4: national-layer Positions + their Wikidata QIDs, and the seeded Persons who held a mapped office,
// so the wikidata-offices feed matches them instead of creating duplicates. Idempotent.

/** Seeded Persons → Wikidata QIDs, each checked by hand (label, office, DOB) on 2026-12-16. */
const PERSON_QIDS = [
  { name: "Droupadi Murmu",   qid: "Q19901232" },  // President, b. 1958-06-20
  { name: "Jagdeep Dhankhar", qid: "Q50410280" },  // Vice President, b. 1951-05-18
  { name: "Narendra Modi",    qid: "Q1058" },      // Prime Minister, b. 1950-09-17
  { name: "Om Birla",         qid: "Q7089335" },   // Speaker of the Lok Sabha, b. 1962-12-04
  { name: "Rajiv Kumar",      qid: "Q112220939" }, // Chief Election Commissioner (not a namesake), b. 1960-02-19
  { name: "Sanjiv Khanna",    qid: "Q60675363" },  // Chief Justice of India, b. 1960-05-14
  // Story 9.3: seeded people the CM/Governor and LoO feeds found as namesakes (2026-12-18). The seed has no birth dates; the
  // seeded State agrees with the office each held per Wikidata.
  { name: "Akhilesh Yadav", qid: "Q417657" },
  { name: "Arvind Kejriwal", qid: "Q59155" },
  { name: "Bhagwant Mann", qid: "Q4900687" },
  { name: "Devendra Fadnavis", qid: "Q16728896" },
  { name: "Farooq Abdullah", qid: "Q3517911" },
  { name: "H.D. Kumaraswamy", qid: "Q251790" },
  { name: "Hemant Soren", qid: "Q13619621" },
  { name: "Himanta Biswa Sarma", qid: "Q5765114" },
  { name: "Jitan Ram Manjhi", qid: "Q16910976" },
  { name: "M.K. Stalin", qid: "Q983475" },
  { name: "Mamata Banerjee", qid: "Q465041" },
  { name: "Manohar Lal Khattar", qid: "Q18336221" },
  { name: "Mohan Yadav", qid: "Q28794137" },
  { name: "Nitish Kumar", qid: "Q122304" },
  { name: "Pinarayi Vijayan", qid: "Q3595385" },
  { name: "Rahul Gandhi", qid: "Q10218" },
  { name: "Rajnath Singh", qid: "Q3506475" },
  { name: "Sharad Pawar", qid: "Q982813" },
  { name: "Shivraj Singh Chouhan", qid: "Q3180602" },
  { name: "Siddaramaiah", qid: "Q7508046" },
  { name: "Sonia Gandhi", qid: "Q163225" },
  { name: "Sukhvinder Singh Sukhu", qid: "Q112191581" },
  { name: "Vishnu Deo Sai", qid: "Q7935991" },
  { name: "Yogi Adityanath", qid: "Q4683097" },
] as const;

async function mapId(entityType: string, entityId: string, system: string, value: string) {
  const ext = await prisma.externalId.findUnique({ where: { system_value: { system, value } }, select: { entityType: true, entityId: true } });
  if (ext && (ext.entityType !== entityType || ext.entityId !== entityId)) {
    throw new Error(`${system}:${value} already maps to ${ext.entityType} ${ext.entityId}, not ${entityType} ${entityId}`);
  }
  if (!ext) await prisma.externalId.create({ data: { entityType, entityId, system, value } });
}

async function main() {
  for (const o of OFFICE_QIDS) {
    const inst = await prisma.institution.findUnique({
      where: { slug: o.institution }, select: { id: true, type: true, constitutionalBasis: true, appointedBy: true, removableBy: true },
    });
    if (!inst) throw new Error(`Institution ${o.institution} missing: run the main seed first`);
    // The office is the Institution itself for "position" rows (President, PM...): copy its basis and appointment.
    const own = inst.type === "position";
    const fields = {
      constitutionalBasis: own ? inst.constitutionalBasis : null, appointedBy: own ? inst.appointedBy : null, removableBy: own ? inst.removableBy : null,
    };
    const existing = await prisma.position.findFirst({ where: { institutionId: inst.id, title: o.title, seatNo: null }, select: { id: true } });
    // Story 9.3: State Offices come only from the catalogue (their State and Tier are there), never created here.
    if (!existing && ["chief-minister", "governor", "ut-administrator"].includes(o.institution)) throw new Error(`${o.title} missing: run prisma/seed-offices.ts first`);
    // Story 8.3: layer/tier/jurisdiction are required. Offices here are all national Tier A (the India row comes from the 8.3 migration).
    const layer = ["lok-sabha", "rajya-sabha", "parliament"].includes(o.institution) ? "PARLIAMENT" : "UNION";
    const india = await prisma.jurisdiction.findUnique({ where: { code: "IN" }, select: { id: true } });
    if (!india) throw new Error("Jurisdiction IN missing: run prisma migrate deploy (8.3 migration) first");
    const pos = existing ?? await prisma.position.create({ data: { title: o.title, institutionId: inst.id, ...fields, layer, tier: "A", jurisdictionId: india.id }, select: { id: true } });
    await mapId("position", pos.id, "wikidata", o.qid);
    console.log(`${existing ? "kept" : "created"} ${o.title} (${o.qid})`);
  }
  for (const p of PERSON_QIDS) {
    const rows = await prisma.person.findMany({ where: { name: p.name }, select: { id: true } });
    if (rows.length !== 1) { console.warn(`skipped ${p.name}: ${rows.length} rows with that name`); continue; }
    await mapId("person", rows[0].id, "wikidata", p.qid);
    console.log(`mapped ${p.name} → ${p.qid}`);
  }
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
