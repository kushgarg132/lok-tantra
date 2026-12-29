import "../src/env";
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { prisma } from "../src/lib/db";
import partyNames from "../src/lib/updater/adapters/eci-stats/parties.json";
import { readReport } from "../src/lib/updater/adapters/eci-stats/read";
import { seatKey, stateKey } from "../src/lib/updater/adapters/sansad-ls";
import { trigramSimilarity } from "../src/lib/updater/match";
import type { LsResults, LsSeat } from "../../shared/src/types/views/ls-results";

// Writes shared/src/data/ls-2024.json from the Election Commission's report 33 (Lok Sabha 2024, detailed results, PDF). It only reads
// the database: the names of States and constituencies. npx tsx scripts/build-ls-2024.ts <report.pdf>
const URL = "https://www.eci.gov.in/eci-backend/public/all_files/GE-2024-statistical-report/33-Constituency-Wise-Detailed-Result.pdf";
const OTHER_NAMES: Record<string, string> = { "NCT OF Delhi": "Delhi" };
/** Names the party list lacks or spells in the wrong case. */
const PARTY_NAMES: Record<string, string> = { ...partyNames, IND: "Independent", JnP: "Janasena Party", AJSUP: "AJSU Party" };
/** The report's own typing: "Dr.sanjay", "Naik.", and a parent's name after "S/O", which is nobody's business here. */
export const cleanName = (s: string) => s.replace(/\s+(S\/O|D\/O|W\/O|Son Of|Father-).*$/i, "").replace(/\.([a-z])(?![a-z])/g, (_, c: string) => `.${c.toUpperCase()}`).replace(/\.([a-z])/g, (_, c: string) => `. ${c.toUpperCase()}`)
  .replace(/\b([a-z])\./g, (_, c: string) => `${c.toUpperCase()}.`).replace(/\s+\.$/, "").replace(/\b(?!Adv|Smt)([A-Za-z]{3,})\.(?=\s|$)/g, "$1");

async function main() {
  const places = await prisma.jurisdiction.findMany({ where: { kind: "PC", validTo: null }, select: { code: true, name: true, parent: { select: { name: true } } } });
  const states = new Map(places.map((p) => [stateKey(p.parent!.name), p.parent!.name]));
  const stateOf = (s: string) => states.get(stateKey(OTHER_NAMES[s] ?? s));
  const report = await readReport(new Uint8Array(readFileSync(process.argv[2])), (n) => !!stateOf(n));

  const votes = new Map<string, number>();
  let all = 0;
  const seats = report.map((r): LsSeat => {
    const state = stateOf(r.state!)!, place = places.find((p) => p.parent!.name === state && p.code.endsWith(`-${r.no}`));
    if (!place) throw new Error(`no constituency ${r.no} (${r.name}) in ${state}`);
    if (trigramSimilarity(place.name, r.name) < 0.4 && seatKey(state, place.name) !== seatKey(state, r.name)) console.log(`check: ${state} ${r.no}: ours ${place.name}, the report's ${r.name}`);
    for (const c of r.rows) { all += c.votes ?? 0; if (!c.nota) votes.set(c.party!, (votes.get(c.party!) ?? 0) + (c.votes ?? 0)); }
    const [won, next] = r.rows.filter((c) => !c.nota).sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0));
    return { state, no: r.no!, name: place.name, winner: cleanName(won.name), party: won.party!, votes: won.votes, runnerUp: cleanName(next.name), runnerUpParty: next.party, margin: won.votes! - next.votes! };
  });
  // Elected unopposed, so the report has no table for it. The name is the one of the member on sansad.in.
  seats.push({ state: "Gujarat", no: 24, name: "Surat", winner: "Mukeshkumar Chandrakaant Dalal", party: "BJP", votes: null, runnerUp: null, runnerUpParty: null, margin: null });
  seats.sort((a, b) => a.state.localeCompare(b.state) || a.no - b.no);

  const won = new Map<string, number>();
  for (const s of seats) won.set(s.party, (won.get(s.party) ?? 0) + 1);
  const parties = Array.from(won, ([code, n]) => ({
    code, name: PARTY_NAMES[code] ?? code, seats: n, share: Math.round((votes.get(code)! / all) * 10000) / 100,
  })).sort((a, b) => b.seats - a.seats || b.share - a.share);
  const out: LsResults = { source: { name: "Election Commission of India, Lok Sabha 2024, report 33", url: URL }, parties, seats };
  const line = (x: unknown) => JSON.stringify(x);
  writeFileSync(join(__dirname, "../../shared/src/data/ls-2024.json"),
    `{\n"source": ${line(out.source)},\n"parties": [\n${parties.map(line).join(",\n")}\n],\n"seats": [\n${seats.map(line).join(",\n")}\n]\n}\n`);
  console.log(seats.length, parties.length);
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
