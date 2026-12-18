import type { ActivityKind } from "@prisma/client";
import { LEGISLATURE, SESSION } from "../adapters/activity";
import type { EntityApplier, Fields } from "./types";

// Activity writes (Story 8.16). The entity is a Person's figures for the 18th Lok Sabha to date: one ActivityRecord per kind.
// ponytail: one legislature and session per applier (LS-18, "term"); a per-session feed needs them in the entity id.

const KINDS: Record<string, ActivityKind> = { attendancePct: "ATTENDANCE_PCT", questions: "QUESTIONS", debates: "DEBATES", privateMemberBills: "PRIVATE_MEMBER_BILLS" };
const COUNTS = ["questions", "debates", "privateMemberBills"];
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const date = (v: unknown) => (typeof v === "string" ? new Date(`${v}T00:00:00Z`) : null);
const scope = (personId: string) => ({ personId, legislature: LEGISLATURE, session: SESSION });

export const activityApplier: EntityApplier = {
  inputKeys: ["label"],

  /** The stored figures, all null when there are none yet; null only when the Person does not exist. */
  async load(tx, personId) {
    if (!(await tx.person.findUnique({ where: { id: personId }, select: { id: true } }))) return null;
    const rows = await tx.activityRecord.findMany({ where: scope(personId), select: { kind: true, value: true, note: true, periodFrom: true, periodTo: true } });
    const of = (k: ActivityKind) => rows.find((r) => r.kind === k);
    const out: Fields = {
      legislature: rows.length ? LEGISLATURE : null, session: rows.length ? SESSION : null,
      periodFrom: ymd(rows[0]?.periodFrom ?? null), periodTo: ymd(rows[0]?.periodTo ?? null),
      note: rows.find((r) => r.note)?.note ?? null,
    };
    for (const [key, kind] of Object.entries(KINDS)) { const v = of(kind)?.value; out[key] = v == null ? null : Number(v); }
    return out;
  },

  async apply(tx, p, meta) {
    if (p.op !== "update" || !p.entityId) throw new Error(`activity: ${p.op} not supported`);
    const a = p.after as Fields;
    // Undo of the first import: nothing was stored before, so the figures go.
    if (a.legislature == null) {
      await tx.activityRecord.deleteMany({ where: scope(p.entityId) });
      return { entityId: p.entityId };
    }
    // An approval may come after a newer file applied: counts to date never go down (an undo may, checkedAt null).
    if (meta.checkedAt) {
      const now = await activityApplier.load(tx, p.entityId);
      const lower = COUNTS.find((k) => typeof a[k] === "number" && typeof now?.[k] === "number" && (a[k] as number) < (now[k] as number));
      if (lower) throw new Error(`activity: ${lower} lower than stored; an older file`);
    }
    const periodFrom = date(a.periodFrom), periodTo = date(a.periodTo);
    const prov = { sourceId: meta.sourceId, sourceUpdatedAt: periodTo, ...(meta.checkedAt ? { lastCheckedAt: meta.checkedAt } : {}) };
    for (const [key, kind] of Object.entries(KINDS)) {
      const value = typeof a[key] === "number" ? (a[key] as number) : null;
      const data = { value, note: value === null ? ((a.note as string | null) ?? "NOT_REPORTED") : null, periodFrom, periodTo, ...prov };
      await tx.activityRecord.upsert({
        where: { personId_legislature_session_kind: { ...scope(p.entityId), kind } },
        create: { ...scope(p.entityId), kind, ...data }, update: data,
      });
    }
    return { entityId: p.entityId };
  },
};
