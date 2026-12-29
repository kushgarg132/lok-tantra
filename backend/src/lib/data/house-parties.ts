import { prisma } from "@/lib/db";
import { foldName } from "@/lib/data/name-search";
import { loadSuppressions, withSuppression, type Suppressions } from "@/lib/data/suppression";
import LS_2024 from "@/data/ls-2024.json";
import type { ElectionsView, LsSeatPage, PartySeats } from "@/types/views/elections";
import type { LsResults } from "@/types/views/ls-results";

// Seats by party in each House (redesign phase 4b). Counts only: the names of MLAs wait for COVERAGE_PUBLIC.

const LS = LS_2024 as LsResults;
/** "UNITED PEOPLES PARTY (LIBERAL)" as "United Peoples Party (Liberal)" and "N.r. Congress" as "N.R. Congress". */
const calm = (name: string) => name.replace(/\b[A-Z]{5,}\b/g, (w) => w[0] + w.slice(1).toLowerCase()).replace(/\b[A-Z]\.[a-z]\./g, (w) => w.toUpperCase());

/** How many of `names`, most first; no name, no row. */
function tally(names: (string | null)[], hidden: Set<string>): PartySeats[] {
  const seats = new Map<string, number>();
  for (const n of names) if (n && !hidden.has(foldName(n))) seats.set(calm(n), (seats.get(calm(n)) ?? 0) + 1);
  return Array.from(seats, ([name, n]) => ({ name, seats: n })).sort((a, b) => b.seats - a.seats || a.name.localeCompare(b.name, "en"));
}

/** Folded names of the parties an admin has hidden. */
export async function hiddenPartyNames(s: Suppressions): Promise<Set<string>> {
  const ids = s.hidden("PoliticalParty");
  return new Set(ids.length ? (await prisma.politicalParty.findMany({ where: { id: { in: ids } }, select: { name: true } })).map((p) => foldName(p.name)) : []);
}

/** The Rajya Sabha now, the latest general election of each assembly, and the parties of the 2024 Lok Sabha. */
export async function getHouseParties(now = new Date()): Promise<Pick<ElectionsView, "ls" | "rs" | "assemblies">> {
  const s = await loadSuppressions(["Person", "Tenure", "Position", "Jurisdiction", "CandidateRecord", "PoliticalParty"]);
  const [seats, elections, hidden] = await Promise.all([
    prisma.position.findMany({
      where: { seatNo: { not: null }, institution: { slug: "rajya-sabha" } },
      select: {
        id: true,
        tenures: {
          where: { startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }] }, orderBy: [{ startDate: "desc" }, { id: "asc" }],
          select: { id: true, partyName: true, lastCheckedAt: true, person: { select: { id: true } } },
        },
      },
    }),
    prisma.election.findMany({
      where: { type: "assembly", kind: "general", status: "declared" }, orderBy: { year: "desc" },
      select: {
        id: true, year: true, totalSeats: true, jurisdiction: { select: { id: true, code: true, name: true } },
        candidates: { where: { result: "won" }, orderBy: { id: "asc" }, select: { id: true, jurisdictionId: true, partyName: true, sourceUrl: true, person: { select: { id: true } } } },
      },
    }),
    hiddenPartyNames(s),
  ]);

  const members = withSuppression(s, "Position", seats).map((p) => withSuppression(s, "Tenure", p.tenures).find((t) => withSuppression(s, "Person", t.person)));
  const checked = members.flatMap((m) => m?.lastCheckedAt?.getTime() ?? []);

  const latest = new Map<string, ElectionsView["assemblies"][number]>();
  for (const e of elections) {
    const place = withSuppression(s, "Jurisdiction", e.jurisdiction);
    if (!place || latest.has(place.code)) continue;
    const winners = new Map(withSuppression(s, "CandidateRecord", e.candidates).filter((c) => !c.person || withSuppression(s, "Person", c.person)).map((c) => [c.jurisdictionId, c]));
    latest.set(place.code, {
      code: place.code, state: place.name, year: e.year, total: e.totalSeats, parties: tally(Array.from(winners.values(), (c) => c.partyName), hidden),
      source: Array.from(winners.values()).find((c) => c.sourceUrl)?.sourceUrl ?? null,
    });
  }

  return {
    ls: { source: LS.source, parties: LS.parties.filter((p) => !hidden.has(foldName(p.name))) },
    rs: {
      parties: tally(members.map((m) => m?.partyName ?? null), hidden), total: seats.length, vacant: seats.filter((p) => !p.tenures.length).length,
      asOf: checked.length ? new Date(Math.max(...checked)).toISOString().slice(0, 10) : null,
    },
    assemblies: Array.from(latest.values()).sort((a, b) => a.state.localeCompare(b.state, "en")),
  };
}

const plain = (name: string) => foldName(name).replace(/ /g, "");

/** The 2024 result seat by seat: by State, and by part of the seat's or the winner's name. */
export async function findLsSeats({ state, q, limit, offset }: { state?: string; q?: string; limit: number; offset: number }): Promise<LsSeatPage> {
  const s = await loadSuppressions(["Person", "PoliticalParty"]);
  const ids = s.hidden("Person");
  // The report's spelling often differs from ours ("Rajesh Ranjan Alias Pappu Yadav"), so a winner is also known by the seat held since that election.
  const people = ids.length ? await prisma.person.findMany({
    where: { id: { in: ids } },
    select: { name: true, tenures: {
      where: { startDate: { lt: new Date("2024-08-01") }, OR: [{ endDate: null }, { endDate: { gt: new Date("2024-06-30") } }], position: { seatNo: { not: null }, institution: { slug: "lok-sabha" } } },
      select: { position: { select: { jurisdiction: { select: { code: true, parent: { select: { name: true } } } } } } },
    } },
  }) : [];
  const hidden = new Set(people.map((p) => plain(p.name)));
  const hiddenSeats = new Set(people.flatMap((p) => (p.tenures ?? []).map(({ position: { jurisdiction: j } }) => `${j?.parent?.name}|${j?.code.split("-").at(-1)}`)));
  const hiddenParties = await hiddenPartyNames(s);
  const hiddenCodes = new Set(LS.parties.filter((p) => hiddenParties.has(foldName(p.name))).map((p) => p.code));
  const party = (code: string | null) => (code && !hiddenCodes.has(code) ? code : null);
  const shown = (name: string | null) => (name && !hidden.has(plain(name)) ? name : null);
  const words = foldName(q ?? "").split(" ").filter(Boolean);
  const found = LS.seats.filter((r) => !state || r.state === state)
    .map((r) => ({ ...r, winner: hiddenSeats.has(`${r.state}|${r.no}`) ? null : shown(r.winner), party: party(r.party), runnerUp: shown(r.runnerUp), runnerUpParty: party(r.runnerUpParty) }))
    .filter((r) => [r.name, r.winner ?? ""].some((x) => words.every((w) => foldName(x).includes(w))));
  return { items: found.slice(offset, offset + limit), total: found.length };
}
