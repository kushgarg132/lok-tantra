import { prisma } from "@/lib/db";
import { loadSuppressions, notHidden, withSuppression } from "@/lib/data/suppression";

export async function getElectionSummaries(type?: string) {
  const s = await loadSuppressions(["ElectionSummary"]);
  return withSuppression(s, "ElectionSummary", await prisma.electionSummary.findMany({
    where: type ? { type } : undefined,
    orderBy: { year: "asc" },
  }));
}

export async function getPartyElectionResults(year?: number, type?: string) {
  const s = await loadSuppressions(["PartyElectionResult"]);
  return withSuppression(s, "PartyElectionResult", await prisma.partyElectionResult.findMany({
    where: {
      ...(year ? { year } : {}),
      ...(type ? { type } : {}),
    },
    orderBy: { seats: "desc" },
  }));
}

/** Lok Sabha party results of the latest election that has a summary (a hidden summary still dates the election). */
export async function getLatestPartyResults() {
  const latest = await prisma.electionSummary.findFirst({
    where: { type: "lok_sabha" },
    orderBy: { year: "desc" },
    select: { year: true },
  });
  if (!latest) return [];
  return getPartyElectionResults(latest.year, "lok_sabha");
}

/** GET /elections (all types): every party result, newest first, capped at 500. */
export async function getRecentPartyResults(take: number) {
  const s = await loadSuppressions(["PartyElectionResult"]);
  return withSuppression(s, "PartyElectionResult", await prisma.partyElectionResult.findMany({
    where: notHidden(s, "PartyElectionResult"),
    orderBy: [{ year: "desc" }, { seats: "desc" }],
    take,
  }));
}

export async function getStateUTs() {
  const s = await loadSuppressions(["StateUT"]);
  return withSuppression(s, "StateUT", await prisma.stateUT.findMany({ orderBy: { lsSeats: "desc" } }));
}

export async function getStateByCode(code: string) {
  const s = await loadSuppressions(["StateUT"]);
  return withSuppression(s, "StateUT", await prisma.stateUT.findUnique({ where: { code } }));
}

/** GET /views/representatives: names of States/UTs with an assembly. */
export async function getAssemblyStateNames() {
  const s = await loadSuppressions(["StateUT"]);
  const rows = await prisma.stateUT.findMany({
    where: { assemblySeats: { gt: 0 } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return withSuppression(s, "StateUT", rows).map((r) => r.name);
}

// `id` is selected for suppression only and stripped: the view's rows have no id.
const strip = <T extends { id: string }>(rows: T[]) => rows.map(({ id: _id, ...r }) => r);

/** GET /views/elections: the four lists of the elections page. */
export async function getElectionsViewData() {
  const s = await loadSuppressions(["PartyElectionResult", "ElectionSummary", "StateElectionResult", "StateAssemblyElection"]);
  const [partyResults, history, stateResults, assemblyElections] = await Promise.all([
    prisma.partyElectionResult.findMany({
      where: { type: "lok_sabha" },
      select: { id: true, year: true, party: true, color: true, seats: true, voteShare: true },
      orderBy: [{ year: "desc" }, { seats: "desc" }],
    }),
    prisma.electionSummary.findMany({
      where: { type: "lok_sabha" },
      select: { id: true, year: true, totalSeats: true, majorWinner: true, majorSeats: true, turnout: true },
      orderBy: { year: "asc" },
    }),
    prisma.stateElectionResult.findMany({
      where: { year: 2024, type: "lok_sabha" },
      select: {
        id: true, state: true, code: true, seats: true, dominant: true, dominantColor: true, dominantSeats: true,
        alliance: true, turnout: true, ndaSeats: true, indiaSeats: true, otherSeats: true,
      },
      orderBy: { seats: "desc" },
    }),
    prisma.stateAssemblyElection.findMany({
      select: {
        id: true, state: true, year: true, totalSeats: true, winner: true, winnerColor: true,
        winnerSeats: true, runnerUp: true, runnerUpSeats: true, turnout: true,
      },
      orderBy: [{ year: "desc" }, { totalSeats: "desc" }],
    }),
  ]);
  return {
    partyResults: strip(withSuppression(s, "PartyElectionResult", partyResults)),
    history: strip(withSuppression(s, "ElectionSummary", history)),
    stateResults: strip(withSuppression(s, "StateElectionResult", stateResults)),
    assemblyElections: strip(withSuppression(s, "StateAssemblyElection", assemblyElections)),
  };
}

// ── Admin (Story 10.1): Election rows per Jurisdiction and their status ──

export const ELECTION_STATUSES = ["scheduled", "counting", "declared"] as const;
export type ElectionStatusValue = (typeof ELECTION_STATUSES)[number];

const ADMIN_ELECTION_SELECT = {
  id: true, year: true, type: true, kind: true, status: true, totalSeats: true,
  jurisdiction: { select: { code: true, name: true } },
} as const;

/** GET /admin/elections: newest first, paginated. */
export async function listElections({ limit, offset }: { limit: number; offset: number }) {
  const [data, total] = await Promise.all([
    prisma.election.findMany({
      select: ADMIN_ELECTION_SELECT,
      orderBy: [{ year: "desc" }, { type: "asc" }, { id: "asc" }],
      take: limit,
      skip: offset,
    }),
    prisma.election.count(),
  ]);
  return { data, total, limit, offset };
}

/** Sets an Election's status; null when there is no such Election. `from` is the previous status, for the audit row. */
export async function setElectionStatus(id: string, status: ElectionStatusValue) {
  const before = await prisma.election.findUnique({ where: { id }, select: { status: true } });
  if (!before) return null;
  const election = await prisma.election.update({ where: { id }, data: { status }, select: ADMIN_ELECTION_SELECT });
  return { from: before.status, election };
}

export interface NewElection { jurisdiction: string; type: "assembly" | "lok_sabha"; year: number; kind: "general" | "bye"; totalSeats: number }

/**
 * Adds an Election as `scheduled` (Story 10.7): a general one on its State (`IN-BR`) or `IN`, a bye-election on its seat
 * (Story 10.1, D-9). "unfit": no such Jurisdiction, or not one for this type and kind. "exists": already on record.
 */
export async function createElection({ jurisdiction, totalSeats, ...e }: NewElection) {
  const j = await prisma.jurisdiction.findUnique({ where: { code: jurisdiction }, select: { id: true } });
  const fits = e.kind === "bye" ? jurisdiction.startsWith(e.type === "assembly" ? "AC-" : "PC-") : e.type === "lok_sabha" ? jurisdiction === "IN" : /^IN-[A-Z]{2}$/.test(jurisdiction);
  if (!j || !fits) return "unfit" as const;
  try {
    return await prisma.election.create({ data: { jurisdictionId: j.id, ...e, totalSeats: e.kind === "bye" ? 1 : totalSeats }, select: ADMIN_ELECTION_SELECT });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") return "exists" as const;
    throw err;
  }
}
