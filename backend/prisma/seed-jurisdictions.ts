import "@/env";
import { prisma } from "@/lib/db";
import { lokSabhaPcsFile, pcCode, rajyaSabhaFile, statesUtsFile } from "./data/eci";

// Story 8.3: India, 36 States/UTs, 543 PCs, English aliases, StateUT/Constituency links, 788 seat Positions.
// Idempotent: upserts only, never deletes or closes. Validity dates stay null: the committed sources give none.

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

async function main() {
  const [ls, rs] = await Promise.all([
    prisma.institution.findUnique({ where: { slug: "lok-sabha" }, select: { id: true } }),
    prisma.institution.findUnique({ where: { slug: "rajya-sabha" }, select: { id: true } }),
  ]);
  if (!ls || !rs) throw new Error("Institutions lok-sabha / rajya-sabha missing: run the main seed first (npm run db:seed)");

  const stateRows = statesUtsFile.rows;
  const pcRows = lokSabhaPcsFile.rows;

  const result = await prisma.$transaction(async (tx) => {
    const india = await tx.jurisdiction.upsert({
      where: { code: "IN" }, update: { name: "India" }, create: { kind: "INDIA", code: "IN", name: "India" }, select: { id: true },
    });
    const stateId = new Map<string, string>(); // isoCode -> id
    for (const s of stateRows) {
      const code = s.isoCode;
      const j = await tx.jurisdiction.upsert({
        where: { code }, update: { name: s.name, parentId: india.id },
        create: { kind: "STATE", code, name: s.name, parentId: india.id }, select: { id: true },
      });
      stateId.set(s.isoCode, j.id);
      const link = await tx.stateUT.updateMany({ where: { code: s.legacyCode }, data: { jurisdictionId: j.id } });
      if (link.count !== 1) throw new Error(`StateUT ${s.legacyCode} (${s.name}) not found: run the main seed first`);
    }
    const pcId = new Map<string, string>(); // pc code -> id
    for (const p of pcRows) {
      const code = pcCode(p.stateIso, p.number);
      const parentId = stateId.get(p.stateIso);
      if (!parentId) throw new Error(`PC ${code}: unknown State ${p.stateIso}`);
      const j = await tx.jurisdiction.upsert({
        where: { code }, update: { name: p.name, parentId, reservation: p.reservation },
        create: { kind: "PC", code, name: p.name, parentId, reservation: p.reservation }, select: { id: true },
      });
      pcId.set(code, j.id);
    }
    // English aliases: the official name of every State/UT and PC.
    const all = await tx.jurisdiction.findMany({ where: { kind: { in: ["STATE", "PC"] } }, select: { id: true, name: true } });
    await tx.jurisdictionAlias.createMany({
      data: all.map((j) => ({ jurisdictionId: j.id, name: j.name, lang: "en", script: "Latn" })),
      skipDuplicates: true,
    });

    // Existing Lok Sabha Constituency rows: (State, number) first, then normalized name. No guessing beyond that.
    const legacyToIso = new Map(stateRows.map((s) => [s.legacyCode, s.isoCode]));
    const existing = await tx.constituency.findMany({ where: { type: "lok_sabha", jurisdictionId: null }, select: { id: true, name: true, number: true, stateCode: true } });
    const byName = new Map(pcRows.map((p) => [`${p.stateIso}|${norm(p.name)}`, pcCode(p.stateIso, p.number)]));
    let matched = 0;
    const unmatched: string[] = [];
    for (const c of existing) {
      const iso = legacyToIso.get(c.stateCode);
      const code = iso ? (c.number != null ? pcCode(iso, c.number) : undefined) : undefined;
      const hit = (code && pcId.has(code) ? code : undefined) ?? (iso ? byName.get(`${iso}|${norm(c.name)}`) : undefined);
      const id = hit ? pcId.get(hit) : undefined;
      if (!id) { unmatched.push(`${c.name} (${c.stateCode})`); continue; }
      await tx.constituency.update({ where: { id: c.id }, data: { jurisdictionId: id } });
      matched++;
    }

    // Story 10.1: one declared general Election per StateAssemblyElection row, on its State (same mapping as the
    // 20261221020100_election_model backfill). Status is never updated here: the admin owns it once the row exists.
    const stateJurisdiction = new Map(
      (await tx.stateUT.findMany({ select: { name: true, jurisdictionId: true } })).map((u) => [u.name, u.jurisdictionId]),
    );
    for (const e of await tx.stateAssemblyElection.findMany({ select: { state: true, year: true, totalSeats: true, turnout: true } })) {
      const jurisdictionId = stateJurisdiction.get(e.state);
      if (!jurisdictionId) throw new Error(`StateAssemblyElection ${e.state} ${e.year}: no State Jurisdiction (rolled back)`);
      await tx.election.upsert({
        where: { jurisdictionId_year_type_kind: { jurisdictionId, year: e.year, type: "assembly", kind: "general" } },
        update: { totalSeats: e.totalSeats, turnout: e.turnout },
        create: { jurisdictionId, year: e.year, type: "assembly", kind: "general", status: "declared", totalSeats: e.totalSeats, turnout: e.turnout },
      });
    }

    // Seat Positions, keyed by (institution, jurisdiction, seatNo). Never touch powers/powerStatements/historyFrom.
    const seat = async (institutionId: string, jurisdictionId: string, seatNo: number, title: string, constitutionalBasis: string) => {
      await tx.position.upsert({
        where: { institutionId_jurisdictionId_seatNo: { institutionId, jurisdictionId, seatNo } },
        update: { title, layer: "PARLIAMENT", tier: "A" },
        create: { title, institutionId, jurisdictionId, seatNo, layer: "PARLIAMENT", tier: "A", constitutionalBasis },
      });
    };
    const stateName = new Map(stateRows.map((s) => [s.isoCode, s.name]));
    for (const p of pcRows) {
      await seat(ls.id, pcId.get(pcCode(p.stateIso, p.number))!, 1, `Member of Lok Sabha, ${p.name} (${stateName.get(p.stateIso)})`, "Art. 81");
    }
    for (const s of rajyaSabhaFile.states) {
      for (let n = 1; n <= s.seats; n++) {
        await seat(rs.id, stateId.get(s.stateIso)!, n, `Member of Rajya Sabha, ${stateName.get(s.stateIso)} (seat ${n})`, "Art. 80");
      }
    }
    for (let n = 1; n <= rajyaSabhaFile.nominated; n++) {
      await seat(rs.id, india.id, n, `Member of Rajya Sabha, nominated (seat ${n})`, "Art. 80");
    }
    // Checked inside the transaction: a wrong count throws and rolls the whole seed back.
    const counts = {
      india: await tx.jurisdiction.count({ where: { kind: "INDIA" } }),
      states: await tx.jurisdiction.count({ where: { kind: "STATE" } }),
      pcs: await tx.jurisdiction.count({ where: { kind: "PC" } }),
      lsSeats: await tx.position.count({ where: { institutionId: ls.id, seatNo: { not: null } } }),
      rsSeats: await tx.position.count({ where: { institutionId: rs.id, seatNo: { not: null } } }),
    };
    const expected = { india: 1, states: 36, pcs: 543, lsSeats: 543, rsSeats: 245 };
    for (const [k, v] of Object.entries(expected)) {
      const got = counts[k as keyof typeof counts];
      if (got !== v) throw new Error(`Count mismatch for ${k}: got ${got}, expected ${v} (rolled back)`);
    }
    return { matched, unmatched, counts };
  }, { timeout: 300_000, maxWait: 30_000 });

  console.log("Jurisdictions seeded:", result.counts, `existing Constituency linked ${result.matched}, unmatched ${result.unmatched.length}`, result.unmatched);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
