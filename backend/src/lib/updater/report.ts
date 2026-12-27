import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { parseFactRef, SuppressionInvalid } from "@/lib/data/suppression-admin";
import type { ReportCounts } from "@/types/updater";

// Error reports (Story 13.4, D19, CV-FR-19): a reader's report on one Fact becomes a held ChangeProposal
// (kind "error_report") in the Review Queue. No email or IP is stored; the status token is returned once, kept hashed.

export const REPORT_SOURCE = "error-reports";
export const REPORT_CHECK = "error_report"; // the failedChecks code: shows the report in the Review Queue list
/** Open reports one Fact may have; the next is refused (409). */
export const MAX_OPEN_PER_FACT = 20;
/** All reports one IST day may take, whatever the Fact; the next is refused (503) until the day turns. */
export const MAX_REPORTS_PER_DAY = 500;
const IST_MS = 5.5 * 3_600_000;

/** 404: the reported Fact does not exist. */
export class ReportFactNotFound extends Error { name = "ReportFactNotFound"; }
/** 409: the Fact already has MAX_OPEN_PER_FACT open reports. */
export class ReportCapReached extends Error { name = "ReportCapReached"; }
/** 503: the day's MAX_REPORTS_PER_DAY are in (a flood); intake resumes on the next IST day. */
export class ReportsPaused extends Error { name = "ReportsPaused"; }

export type ReportInput = { ref: string; value?: string; link?: string; note?: string };

/** null when `ref` is a valid `Entity.field#id` (P5) for a Fact entity and field, else why not. */
export function factRefError(ref: string): string | null {
  try { parseFactRef(ref); return null; } catch (e) {
    if (e instanceof SuppressionInvalid) return e.message;
    throw e;
  }
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
/** The day's synthetic run, one per IST day. */
export const reportRunId = (now: Date) => `${REPORT_SOURCE}-${new Date(now.getTime() + IST_MS).toISOString().slice(0, 10)}`;

type Delegate = { findUnique(a: { where: { id: string }; select: { id: true } }): Promise<unknown> };

/** Files a report and returns its status token (shown once). Throws ReportFactNotFound or ReportCapReached. */
export async function fileReport(input: ReportInput, now = new Date()): Promise<{ token: string }> {
  const ref = input.ref.trim();
  const { entityType, field: factField, entityId } = parseFactRef(ref);
  const field = ref.slice(ref.indexOf(".") + 1, ref.indexOf("#")); // as reported, not the "*" a whole-row field hides as
  // The Fact as hidden and counted: every whole-row spelling (name, title, id, *) is one Fact, so one cap (4.3 review).
  const key = `${entityType}.${factField}#${entityId}`;

  const token = randomBytes(32).toString("base64url");
  const runId = reportRunId(now);
  try {
    await prisma.updateRun.upsert({
      where: { id: runId }, update: {},
      create: { id: runId, source: REPORT_SOURCE, status: "running", trigger: "report", startedAt: now },
    });
  } catch (e) {
    if ((e as { code?: string }).code !== "P2002") throw e; // the day's first two reports raced: the other one made it
  }
  await prisma.$transaction(async (tx) => {
    // Serialises reports on one Fact, so two parallel requests cannot both be the 20th.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
    const model = (tx as unknown as Record<string, Delegate>)[entityType[0].toLowerCase() + entityType.slice(1)];
    // A row hidden whole (Suppression "*") answers as missing: the report route must not confirm it exists.
    const hidden = await tx.suppression.findFirst({ where: { entityType, entityId, field: "*" }, select: { id: true } });
    if (hidden || !(await model.findUnique({ where: { id: entityId }, select: { id: true } }))) throw new ReportFactNotFound(`${entityType} ${entityId} not found`);
    if (await tx.changeProposal.count({ where: { runId } }) >= MAX_REPORTS_PER_DAY) throw new ReportsPaused(`${runId} is full`);
    const open = await tx.changeProposal.count({ where: { kind: "error_report", matchKey: key, status: "NEEDS_REVIEW" } });
    if (open >= MAX_OPEN_PER_FACT) throw new ReportCapReached(`${key} has ${open} open reports`);
    await tx.changeProposal.create({ data: {
      runId, kind: "error_report", source: REPORT_SOURCE, entityType, entityId, matchKey: key, op: "update",
      after: { field, value: input.value ?? null, link: input.link ?? null, note: input.note ?? null },
      status: "NEEDS_REVIEW", failedChecks: [REPORT_CHECK], sourceUrl: input.link ?? "", reportTokenHash: hashToken(token),
    } });
  });
  return { token };
}

const STATUS: Record<string, "open" | "accepted" | "rejected"> = { NEEDS_REVIEW: "open", APPROVED: "accepted", REJECTED: "rejected" };

/** The reader's view of their report: never the report text. null when the token is unknown. */
export async function reportStatus(token: string) {
  const p = await prisma.changeProposal.findUnique({
    where: { reportTokenHash: hashToken(token) }, select: { matchKey: true, status: true, createdAt: true, kind: true },
  });
  if (!p || p.kind !== "error_report") return null;
  return { ref: p.matchKey, status: STATUS[p.status] ?? "open", createdAt: p.createdAt.toISOString() };
}

/** Open error reports by the reported Person's current party (Story 13.6, D19): a burst on one party is a campaign signal. */
export async function reportCountsByParty(): Promise<ReportCounts> {
  // shortcut: reads every open report (at most 500 a day are filed); move to SQL GROUP BY if the open queue grows past ~10k.
  const open = await prisma.changeProposal.findMany({ where: { kind: "error_report", status: "NEEDS_REVIEW" }, select: { entityType: true, entityId: true } });
  const ids = (t: string) => Array.from(new Set(open.filter((r) => r.entityType === t && r.entityId).map((r) => r.entityId!)));
  // The Fact entities that name one Person (FACT_ENTITIES): the Person itself, a Tenure, an ActivityRecord, a CandidateRecord, an Affidavit, an AffidavitCase.
  const [tenures, activity, candidacies, affidavits, cases] = await Promise.all([
    prisma.tenure.findMany({ where: { id: { in: ids("Tenure") } }, select: { id: true, personId: true } }),
    prisma.activityRecord.findMany({ where: { id: { in: ids("ActivityRecord") } }, select: { id: true, personId: true } }),
    prisma.candidateRecord.findMany({ where: { id: { in: ids("CandidateRecord") } }, select: { id: true, personId: true } }),
    prisma.affidavit.findMany({ where: { id: { in: ids("Affidavit") } }, select: { id: true, candidateRecord: { select: { personId: true } } } }),
    prisma.affidavitCase.findMany({ where: { id: { in: ids("AffidavitCase") } }, select: { id: true, affidavit: { select: { candidateRecord: { select: { personId: true } } } } } }),
  ]);
  const via = new Map([
    ...[...tenures, ...activity, ...candidacies].map((r) => [r.id, r.personId] as const),
    ...affidavits.map((r) => [r.id, r.candidateRecord.personId] as const), ...cases.map((r) => [r.id, r.affidavit.candidateRecord.personId] as const),
  ]);
  const personOf = (r: { entityType: string; entityId: string | null }) => (r.entityType === "Person" ? r.entityId : r.entityId ? via.get(r.entityId) : undefined) ?? null;
  const personIds = Array.from(new Set(open.map(personOf).filter((x): x is string => !!x)));
  const people = await prisma.person.findMany({ where: { id: { in: personIds } }, select: { id: true, partyId: true } });
  const partyIds = Array.from(new Set(people.map((p) => p.partyId).filter((x): x is string => !!x)));
  const parties = await prisma.politicalParty.findMany({ where: { id: { in: partyIds } }, select: { id: true, name: true } });
  const partyName = new Map(parties.map((p) => [p.id, p.name]));
  const partyOf = new Map(people.map((p) => [p.id, p.partyId ? partyName.get(p.partyId) ?? null : null]));

  const counts = new Map<string | null, number>();
  let notAboutPerson = 0;
  for (const r of open) {
    const pid = personOf(r);
    if (!pid || !partyOf.has(pid)) { notAboutPerson++; continue; } // a Fact not about a Person, or a Person since deleted
    const party = partyOf.get(pid)!;
    counts.set(party, (counts.get(party) ?? 0) + 1);
  }
  const data = Array.from(counts, ([party, n]) => ({ party, open: n }))
    .sort((a, b) => b.open - a.open || (a.party === null ? 1 : b.party === null ? -1 : a.party.localeCompare(b.party))); // no party last
  return { data, notAboutPerson, total: open.length };
}
