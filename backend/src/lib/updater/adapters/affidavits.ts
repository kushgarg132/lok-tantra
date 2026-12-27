import { z } from "zod";
import { prisma } from "@/lib/db";
import { affidavitApplier } from "../apply/affidavit";
import type { Tx } from "../apply/types";
import { ImportInvalid, proposalSchema, redactDeep } from "../contract";
import { stableJson } from "../json";
import { normalizeName } from "../match";
import { CASE_TEXT_MAX } from "../rules/affidavit";
import type { ElectionRef, Proposal, RawDoc, SourceAdapter } from "../types";
import { label, refOf, seatIn, systemOf } from "./eci-results";

// Candidate affidavits (Story 10.10), typed as JSON from the filings on affidavit.eci.gov.in (docs/etl-pipelines.md). Import-only:
// the candidate page looked at on 2026-12-27 had no declared figure as text, only the party, seat and status, and the affidavit
// as a file to download. Files are not read by machine (no OCR). MyNeta is the locked `myneta` adapter; its pages are refused here as well.

export const ID = "affidavits";
export const KEY_HINT = "the Election, e.g. IN-BR:assembly:2025:general, or AC-IN-BR-1:assembly:2026:bye for a bye-election";

/** The filing on a government site (ECI, a Chief Electoral Officer, a District). Never a site that republishes it. */
export const onOfficialSite = (url: string) => {
  try { const u = new URL(url); return /^https?:$/.test(u.protocol) && !u.username && !u.password && /\.(?:gov|nic)\.in$/i.test(u.hostname); } catch { return false; }
};

const amount = z.number().int().nonnegative().safe();
const text = (max: number) => z.string().trim().min(1).max(max);
const row = z.object({
  seat: z.string(), name: text(200),
  /** Only read to tell two candidates of one name in one seat apart. */
  party: text(200).optional(),
  filingUrl: z.string().max(2000).refine(onOfficialSite, "filingUrl must be the filing on a .gov.in or .nic.in site"),
  totalAssets: amount, totalLiabilities: amount.nullable().optional(), education: text(300).nullable().optional(),
  caseCount: z.number().int().nonnegative(),
  cases: z.array(z.object({ text: text(CASE_TEXT_MAX), sections: text(300).optional(), status: text(300).optional() }).strict()),
}).strict();
const bodySchema = z.object({ affidavits: z.array(row).min(1) }).strict();
type Row = z.infer<typeof row>;

const rowsOf = (doc: RawDoc) => bodySchema.parse(JSON.parse(doc.body)).affidavits;

/** The stored candidacy of each row, by seat and name; null without exactly one. */
async function candidacies(ref: ElectionRef, rows: Row[]) {
  const election = await prisma.election.findFirst({ where: { type: ref.type, year: ref.year, kind: ref.kind, jurisdiction: { code: ref.jurisdiction } }, select: { id: true } });
  if (!election) throw new ImportInvalid(`affidavits: ${label(ref)} is not on record`);
  const seats = Array.from(new Set(rows.map((r) => r.seat)));
  const [records, ballot] = await Promise.all([
    prisma.candidateRecord.findMany({
      where: { electionId: election.id, personId: { not: null }, jurisdiction: { code: { in: seats } } },
      select: { id: true, personId: true, status: true, partyName: true, jurisdiction: { select: { code: true, name: true } }, person: { select: { name: true, aliases: { select: { name: true } } } } },
    }),
    // The name on the results page, which a merge or a match to a sitting member can leave off the Person.
    prisma.externalId.findMany({ where: { entityType: "person", system: { in: seats.map((s) => systemOf(ref, s)) } }, select: { system: true, value: true, entityId: true } }),
  ]);
  const names = (r: (typeof records)[number]) => [r.person!.name, ...r.person!.aliases.map((a) => a.name),
    ...ballot.filter((b) => b.entityId === r.personId && b.system === systemOf(ref, r.jurisdiction.code)).map((b) => b.value.split(/[|#]/)[0])].map(normalizeName);
  const known = new Map(records.map((r) => [r.id, new Set(names(r))]));
  return rows.map((row) => {
    let found = records.filter((r) => r.jurisdiction.code === row.seat && known.get(r.id)!.has(normalizeName(row.name)));
    if (found.length > 1 && row.party) found = found.filter((r) => normalizeName(r.partyName ?? "") === normalizeName(row.party!));
    return found.length === 1 && found[0].status === "contested" ? found[0] : null;
  });
}

/** Where a row is in the file: never the candidate's name (the reason of a refused upload is logged). */
const places = (rows: Row[], at: number[]) => `${at.slice(0, 10).map((i) => `row ${i + 1} (${rows[i].seat})`).join(", ")}${at.length > 10 ? ` and ${at.length - 10} more` : ""}`;

const after = z.object({
  label: z.string(), totalAssets: z.number(), totalLiabilities: z.number().nullable(), education: z.string().nullable(), caseCount: z.number(),
  cases: z.array(z.object({ text: z.string(), sections: z.string().optional(), status: z.string().optional() }).strict()), filingUrl: z.string(),
}).strict();

export const affidavits: SourceAdapter = {
  id: ID,
  scraperSource: "ECI_PORTAL",
  cadence: "0 0 1 1 *", // never registered: importOnly
  importOnly: true,
  importTypes: ["json"],
  importKey: KEY_HINT,
  pauseImports: true,
  schema: proposalSchema("affidavit", "update", after),
  freeTextFields: ["cases", "education"],
  expectsItems: true,

  fetch: async () => [],

  /** Masked here as well as by the runner, so the file on disk already holds no phone, PAN, address or relative's name. */
  importBody(body) {
    const r = bodySchema.safeParse(JSON.parse(body));
    if (!r.success) {
      const [i] = r.error.issues; // an unknown key is named, a value never is
      throw new ImportInvalid(`affidavits: ${i.path.join(".") || "file"}: ${i.message}`);
    }
    return JSON.stringify({ affidavits: r.data.affidavits.map((a) => ({ ...a, education: redactDeep(a.education ?? null), cases: redactDeep(a.cases) })) });
  },

  async parse(doc) {
    const ref = refOf(doc.key);
    if (!ref) throw new ImportInvalid(`affidavits: the key must be ${KEY_HINT}`);
    if (!onOfficialSite(doc.url)) throw new ImportInvalid("affidavits: the document URL must be on a .gov.in or .nic.in site");
    const rows = rowsOf(doc), all = rows.map((_, i) => i);
    const foreign = all.filter((i) => !seatIn(ref, rows[i].seat));
    if (foreign.length) throw new ImportInvalid(`affidavits: not a seat of ${label(ref)}: ${places(rows, foreign)}`);
    const found = await candidacies(ref, rows);
    const unknown = all.filter((i) => !found[i]);
    if (unknown.length) throw new ImportInvalid(`affidavits: no single candidate of that name on record: ${places(rows, unknown)}. Load the results first, write the name as on the results page, add the party for namesakes`);
    const twice = all.filter((i) => found.findIndex((f) => f!.id === found[i]!.id) !== i);
    if (twice.length) throw new ImportInvalid(`affidavits: the candidate is in the file twice: ${places(rows, twice)}`);
    return rows.map((r, i): Proposal => {
      const c = found[i]!;
      return {
        entityType: "affidavit", op: "update", matchKey: `affidavit:${c.id}`, entityId: c.id, sourceUrl: r.filingUrl, group: `Affidavits, ${label(ref)}`,
        after: {
          label: `${c.person!.name}, ${c.jurisdiction.name}`, totalAssets: r.totalAssets, totalLiabilities: r.totalLiabilities ?? null, education: r.education ?? null,
          caseCount: r.caseCount, cases: r.cases, filingUrl: r.filingUrl,
        },
      };
    });
  },

  /** A row equal to the stored affidavit confirms it. */
  async checkedScope(doc) {
    const rows: { id: string; matchKey: string }[] = [];
    for (const p of await affidavits.parse(doc)) {
      const now = await affidavitApplier.load(prisma as unknown as Tx, p.entityId!);
      if (now && Object.keys(p.after).every((k) => k === "label" || stableJson(now[k]) === stableJson(p.after[k]))) rows.push({ id: p.entityId!, matchKey: p.matchKey });
    }
    return { entityType: "affidavit", rows };
  },

  async recordCounts() {
    const n = await prisma.affidavit.count();
    return { active: n, total: n };
  },
};
