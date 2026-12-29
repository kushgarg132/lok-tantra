import { PrismaClient } from "@prisma/client";
import { LOK_SABHA_RESULTS } from "@shared/data/lok-sabha-results";

// One-off: the seed added a "Left" row (and SP in 2019) to the 2014, 2019 and 2024 Lok Sabha tables without lowering
// "Others", so those years totalled more than 543. Safe to run again: it then changes nothing.
//   npx tsx scripts/fix-others-seats.ts

const STALE = { 2014: 137, 2019: 74, 2024: 88 } as const;
const YEARS = [2014, 2019, 2024] as const;
type Row = { year: number; party: string; seats: number };

/** The "Others" rows to change. Throws, so nothing is written, when the rows are not the ones this fix is for. */
export function correctOthers(rows: Row[]): { year: number; from: number; to: number }[] {
  return YEARS.flatMap((year) => {
    const ofYear = rows.filter((r) => r.year === year);
    const from = ofYear.find((r) => r.party === "Others")?.seats;
    const to = LOK_SABHA_RESULTS.find((r) => r.year === year && r.party === "Others")!.seats;
    if (from !== to && from !== STALE[year]) throw new Error(`${year}: "Others" is ${from}, expected ${STALE[year]} or ${to}`);
    const total = ofYear.reduce((s, r) => s + r.seats, 0) - from + to;
    if (total !== 543) throw new Error(`${year}: would total ${total}, not 543`);
    return from === to ? [] : [{ year, from, to }];
  });
}

async function main() {
  const prisma = new PrismaClient();
  const type = "lok_sabha";
  try {
    await prisma.$transaction(async (tx) => {
      const read = () => tx.partyElectionResult.findMany({ where: { type, year: { in: [...YEARS] } } });
      const show = (label: string, rows: Row[]) => {
        for (const y of YEARS) {
          const ofYear = rows.filter((r) => r.year === y);
          console.log(label, y, "Others", ofYear.find((r) => r.party === "Others")?.seats, "total", ofYear.reduce((s, r) => s + r.seats, 0));
        }
      };
      const before = await read();
      show("before", before);
      for (const { year, from, to } of correctOthers(before)) {
        // The stored share still counts the parties split out of "Others", so it goes too.
        const { count } = await tx.partyElectionResult.updateMany({ where: { type, year, party: "Others", seats: from }, data: { seats: to, voteShare: null } });
        if (count !== 1) throw new Error(`${year}: changed ${count} rows, expected 1`);
      }
      show("after", await read());
    });
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1]?.endsWith("fix-others-seats.ts")) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
