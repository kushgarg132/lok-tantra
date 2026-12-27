import { z } from "zod";
import { prisma } from "@/lib/db";
import { ImportInvalid, aliasSchema, proposalSchema } from "../contract";
import { parseCsv } from "../csv";
import type { Proposal, RawDoc, SourceAdapter } from "../types";

// Districts from the Local Government Directory (Story 11.1, D34). Every LGD download asks for a captcha, so a person saves
// "All Districts of India" (or of one State) and uploads it as CSV at /admin/imports. The file lists current Districts only,
// so a stored District it leaves out is closed, and a new code opens one. Format: docs/etl-pipelines.md#lgd.
// Unchecked against a real file: the column names are matched loosely, and a missing one refuses the upload.

/** LGD State codes, read from the State list of lgdirectory.gov.in on 2026-12-27. */
export const LGD_STATES: Record<string, string> = {
  1: "IN-JK", 2: "IN-HP", 3: "IN-PB", 4: "IN-CH", 5: "IN-UK", 6: "IN-HR", 7: "IN-DL", 8: "IN-RJ", 9: "IN-UP", 10: "IN-BR", 11: "IN-SK", 12: "IN-AR",
  13: "IN-NL", 14: "IN-MN", 15: "IN-MZ", 16: "IN-TR", 17: "IN-ML", 18: "IN-AS", 19: "IN-WB", 20: "IN-JH", 21: "IN-OD", 22: "IN-CG", 23: "IN-MP",
  24: "IN-GJ", 27: "IN-MH", 28: "IN-AP", 29: "IN-KA", 30: "IN-GA", 31: "IN-LD", 32: "IN-KL", 33: "IN-TN", 34: "IN-PY", 35: "IN-AN", 36: "IN-TS",
  37: "IN-LA", 38: "IN-DH",
};

/** Official renamings: whichever name LGD prints, the others become aliases, so search finds the District by any of them. */
const RENAMED: Record<string, string[][]> = {
  "IN-MH": [["Aurangabad", "Chhatrapati Sambhajinagar"], ["Osmanabad", "Dharashiv"], ["Ahmednagar", "Ahilyanagar"]],
  "IN-UP": [["Allahabad", "Prayagraj"], ["Faizabad", "Ayodhya"]],
  "IN-HR": [["Gurgaon", "Gurugram"], ["Mewat", "Nuh"]],
  "IN-MP": [["Hoshangabad", "Narmadapuram"]],
  "IN-KA": [["Bangalore Urban", "Bengaluru Urban"], ["Bangalore Rural", "Bengaluru Rural"], ["Belgaum", "Belagavi"], ["Bellary", "Ballari"], ["Bijapur", "Vijayapura"],
    ["Gulbarga", "Kalaburagi"], ["Mysore", "Mysuru"], ["Shimoga", "Shivamogga"], ["Tumkur", "Tumakuru"], ["Chikmagalur", "Chikkamagaluru"]],
};
const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
/** Latin spellings to store beside `name`: other names of a renamed District. */
const aliasesOf = (state: string, name: string) =>
  (RENAMED[state] ?? []).filter((g) => g.some((n) => letters(n) === letters(name))).flat().filter((n) => n !== name).map((n) => ({ name: n, lang: "en", script: "Latn" }));

const invalid = (why: string) => new ImportInvalid(`lgd: ${why}`);

export interface LgdDistrict { code: string; name: string; state: string }

/** The Districts of a file. Lines above the header row (LGD prints a title) are skipped. */
export function readDistricts(body: string): LgdDistrict[] {
  const rows = parseCsv(body);
  const head = (r: string[]) => {
    const h = r.map(letters);
    return { state: h.findIndex((c) => /^state(lgd)?code$/.test(c)), code: h.findIndex((c) => /^district(lgd)?code$/.test(c)), name: h.findIndex((c) => /^districtname(in)?(english)?$/.test(c)) };
  };
  const at = rows.findIndex((r) => Object.values(head(r)).every((i) => i >= 0));
  if (at < 0) throw invalid("no header row with the columns State Code, District Code and District Name (In English)");
  const col = head(rows[at]);
  const seen = new Set<string>(), out: LgdDistrict[] = [];
  rows.slice(at + 1).forEach((r, i) => {
    if (r.every((c) => !c.trim())) return;
    const line = `row ${at + i + 2}`;
    const code = (r[col.code] ?? "").trim(), name = (r[col.name] ?? "").trim().replace(/\s+/g, " "), state = LGD_STATES[(r[col.state] ?? "").trim()];
    if (!state) throw invalid(`${line}: unknown State Code`);
    if (!/^[1-9]\d{0,3}$/.test(code)) throw invalid(`${line}: District Code is not a number`);
    if (!name || name.length > 100) throw invalid(`${line}: no District name`);
    if (seen.has(code)) throw invalid(`${line}: District Code ${code} is there twice`);
    seen.add(code);
    out.push({ code: `LGD-${code}`, name, state });
  });
  if (!out.length) throw invalid("the file lists no District");
  return out;
}

const day = z.string().nullable();
const today = () => new Date().toISOString().slice(0, 10);

export const lgd: SourceAdapter = {
  id: "lgd",
  scraperSource: "LGD",
  cadence: "0 0 1 1 *", // never registered: importOnly
  importOnly: true,
  importTypes: ["csv"],
  expectsItems: true,
  latestWins: true, // a change still in review carries the day of its import: the next file replaces it
  schema: z.union([
    proposalSchema("district", "create", z.object({ code: z.string(), name: z.string(), state: z.string(), validFrom: day, aliases: z.array(aliasSchema) }).strict()),
    proposalSchema("district", "update", z.object({ name: z.string().optional(), state: z.string().optional(), validTo: z.null().optional(), aliases: z.array(aliasSchema).optional() }).strict()),
    proposalSchema("district", "close", z.object({ validTo: z.string() }).strict()),
  ]),

  async fetch(): Promise<RawDoc[]> { return []; },
  countItems: (doc) => readDistricts(doc.body).length,

  async parse(doc: RawDoc): Promise<Proposal[]> {
    const listed = readDistricts(doc.body);
    const stored = await prisma.jurisdiction.findMany({ where: { kind: "DISTRICT" }, select: { id: true, code: true, name: true, validTo: true, parent: { select: { code: true } } } });
    const byCode = new Map(stored.map((d) => [d.code, d]));
    const states = new Set(listed.map((d) => d.state)), codes = new Set(listed.map((d) => d.code));
    const known = new Set(stored.map((d) => d.parent?.code));
    const p = (d: { code: string; state: string }) => ({ entityType: "district", matchKey: `lgd:${d.code}`, sourceUrl: doc.url, group: d.state });
    const out: Proposal[] = [];
    for (const d of listed) {
      const was = byCode.get(d.code), aliases = aliasesOf(d.state, d.name);
      if (!was) {
        // A State's first list dates nothing. Later, a new code is a District made since: its day waits for a human (rules/district.ts).
        out.push({ ...p(d), op: "create", after: { ...d, validFrom: known.has(d.state) ? today() : null, aliases } });
        continue;
      }
      const after = {
        ...(was.name === d.name ? {} : { name: d.name, aliases }),
        ...(was.parent?.code === d.state ? {} : { state: d.state }),
        ...(was.validTo ? { validTo: null } : {}),
      };
      if (Object.keys(after).length) out.push({ ...p(d), op: "update", entityId: was.id, after });
    }
    // Only States the file covers: a file of one State says nothing about the others.
    const open = stored.filter((d) => !d.validTo && states.has(d.parent?.code ?? ""));
    const gone = open.filter((d) => !codes.has(d.code));
    if (gone.length > Math.max(3, open.length / 5)) throw invalid(`the file leaves out ${gone.length} of the ${open.length} Districts on record: is it complete?`);
    for (const d of gone) out.push({ ...p({ code: d.code, state: d.parent!.code }), op: "close", entityId: d.id, after: { validTo: today() } });
    return out;
  },

  async recordCounts() {
    const n = await prisma.jurisdiction.count({ where: { kind: "DISTRICT", validTo: null } });
    return { active: n, total: n };
  },
};
