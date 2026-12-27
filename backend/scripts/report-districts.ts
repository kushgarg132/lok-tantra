import "@/env";
import { prisma } from "@/lib/db";
import { DISTRICT_OFFICES } from "@/lib/updater/apply/district";

// Checks the Districts on record (Epic 11); reads only. Exit code 1 when a check fails. Usage: npm run report:districts -w backend

async function main() {
  const open = { kind: "DISTRICT", validTo: null } as const;
  const districts = await prisma.jurisdiction.count({ where: open });
  const offices = await prisma.position.count({ where: { layer: "DISTRICT", tier: "B", jurisdiction: open } });
  const want = districts * DISTRICT_OFFICES.length;
  console.log(`Districts: ${districts}; Offices: ${offices}, expected ${want}`);
  if (!districts || offices !== want) process.exitCode = 1;

  const legacy = await prisma.district.findMany({ where: { jurisdictionId: null }, select: { name: true, state: { select: { name: true } }, _count: { select: { pinCodes: true } } } });
  console.log(`Legacy District rows not linked: ${legacy.length}`);
  for (const d of legacy) console.log(`  ${d.name} (${d.state.name}), ${d._count.pinCodes} PIN codes`);

  // Story 11.2: every current AC and PC lies in at least one current District.
  for (const kind of ["AC", "PC"] as const) {
    const current = { kind, validTo: null } as const;
    const [total, without] = await Promise.all([
      prisma.jurisdiction.count({ where: current }),
      prisma.jurisdiction.findMany({ where: { ...current, districtsOf: { none: { district: { validTo: null } } } }, select: { code: true, name: true, reservation: true }, orderBy: { code: "asc" } }),
    ]);
    const missing = without.filter((c) => c.reservation !== "SANGHA"); // Sikkim's Sangha seat has no area
    console.log(`${kind} with a District: ${total - without.length} of ${total}; missing ${missing.length}, without an area ${without.length - missing.length}`);
    for (const c of missing) console.log(`  ${c.code} ${c.name}`);
    if (missing.length) process.exitCode = 1;
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
