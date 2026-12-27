import { z } from "zod";
import { prisma } from "@/lib/db";
import { ImportInvalid, proposalSchema } from "../contract";
import { csvRecords } from "../csv";
import { stableJson } from "../json";
import type { Proposal, RawDoc, SourceAdapter } from "../types";

// The Districts of each Constituency (Story 11.2), from a CSV a person makes from an official list and uploads at
// /admin/imports: one row per pair, `constituency` (AC-IN-RJ-1 or PC-IN-RJ-1) and `district` (its LGD code). A Constituency's
// rows replace what is stored for it; one that the file does not name is left alone. Format: docs/etl-pipelines.md.

/** The largest State has 483 (Uttar Pradesh). A run applies in one transaction of at most 60 s: all 4,666 at once did not fit. */
const MAX_CONSTITUENCIES = 500;

const invalid = (why: string) => new ImportInvalid(`district-constituencies: ${why}`);

/** Constituency code -> its District codes, sorted. */
export function readPairs(body: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  csvRecords(body).forEach((r, i) => {
    const constituency = (r.constituency ?? "").trim(), district = (r.district ?? "").trim().replace(/^LGD-/, "");
    if (!/^(AC|PC)-IN-[A-Z]{2}-[1-9]\d*$/.test(constituency)) throw invalid(`entry ${i + 1}: constituency must be a code like AC-IN-RJ-1`);
    if (!/^[1-9]\d{0,3}$/.test(district)) throw invalid(`entry ${i + 1}: district must be an LGD code`);
    const list = out.get(constituency) ?? [];
    if (!list.includes(`LGD-${district}`)) list.push(`LGD-${district}`);
    out.set(constituency, list);
  });
  if (!out.size) throw invalid("the file has no rows under the columns constituency, district");
  if (out.size > MAX_CONSTITUENCIES) throw invalid(`${out.size} constituencies in one file, at most ${MAX_CONSTITUENCIES}: upload one State at a time`);
  out.forEach((v) => v.sort());
  return out;
}

const after = z.object({ constituency: z.string(), districts: z.array(z.string()) }).strict();

export const districtConstituencies: SourceAdapter = {
  id: "district-constituencies",
  scraperSource: "LGD",
  cadence: "0 0 1 1 *", // never registered: importOnly
  importOnly: true,
  importTypes: ["csv"],
  expectsItems: true,
  schema: z.union([proposalSchema("district_constituency", "create", after), proposalSchema("district_constituency", "update", after)]),

  async fetch(): Promise<RawDoc[]> { return []; },
  countItems: (doc) => readPairs(doc.body).size,

  async parse(doc: RawDoc): Promise<Proposal[]> {
    const pairs = readPairs(doc.body);
    const open = { validTo: null, parentId: { not: null } } as const;
    const [seats, districts, stored] = await Promise.all([
      prisma.jurisdiction.findMany({ where: { ...open, kind: { in: ["AC", "PC"] } }, select: { id: true, code: true, parentId: true } }),
      prisma.jurisdiction.findMany({ where: { ...open, kind: "DISTRICT" }, select: { id: true, code: true, parentId: true } }),
      prisma.districtConstituency.findMany({ select: { constituencyId: true, district: { select: { code: true } } } }),
    ]);
    const seat = new Map(seats.map((s) => [s.code, s])), state = new Map(districts.map((d) => [d.code, d.parentId]));
    const now = new Map<string, string[]>();
    for (const r of stored) now.set(r.constituencyId, [...(now.get(r.constituencyId) ?? []), r.district.code]);

    const out: Proposal[] = [];
    pairs.forEach((codes, constituency) => {
      const s = seat.get(constituency);
      if (!s) throw invalid(`${constituency} is not a current constituency on record`);
      for (const c of codes) {
        if (!state.has(c)) throw invalid(`${c} is not a current District on record: import the Districts first (lgd)`);
        if (state.get(c) !== s.parentId) throw invalid(`${c} and ${constituency} are in different States`);
      }
      const was = now.get(s.id)?.sort();
      if (stableJson(was) === stableJson(codes)) return;
      out.push({ entityType: "district_constituency", op: was ? "update" : "create", entityId: s.id, matchKey: `districts:${constituency}`,
        after: { constituency, districts: codes }, sourceUrl: doc.url, group: constituency.slice(3, 8) });
    });
    return out;
  },

  async recordCounts() {
    const n = (await prisma.districtConstituency.groupBy({ by: ["constituencyId"] })).length;
    return { active: n, total: n };
  },
};
