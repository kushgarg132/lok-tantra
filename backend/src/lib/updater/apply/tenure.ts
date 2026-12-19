import type { Prisma } from "@prisma/client";
import { assertTenureDates } from "@/lib/services/tenure-dates";
import { createLogger } from "@/lib/observability/logger";
import { personRefOf } from "../match";
import type { EntityApplier, Fields, Tx } from "./types";

const log = createLogger("UPDATER");

// Tenure writes for the updater (Story 5.4). Writes go through `tx` (the service functions use the global
// client and would escape the transaction); the Neo4j event is published after commit (§5.4).

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const date = (v: unknown) => (typeof v === "string" ? new Date(`${v}T00:00:00Z`) : v == null ? null : undefined);
const SELECT = { id: true, personId: true, positionId: true, startDate: true, endDate: true, startDateApproximate: true, mechanism: true } as const;
const OWN = { ...SELECT, partyName: true, termNo: true } as const;
type Row = Prisma.TenureGetPayload<{ select: typeof SELECT }>;

// sync-queue opens Redis at import: load it (once) only when a committed write must be published.
let syncQueue: Promise<typeof import("@/lib/neo4j/sync-queue")> | null = null;
const publish = (action: "upsert" | "delete", row: Row | { id: string }) => () => {
  syncQueue ??= import("@/lib/neo4j/sync-queue");
  syncQueue
    .then((m) => (action === "upsert" ? m.publishTenureSync("upsert", row as Row) : m.publishTenureSync("delete", row)))
    .catch((e) => {
      syncQueue = null; // a failed import is retried next time; the neo4j-sync reconcile job repairs the missed event
      log.error("tenure sync publish failed", { action, id: row.id, error: e instanceof Error ? e.message : String(e) });
    });
};

async function personFor(tx: Tx, after: Fields): Promise<string> {
  if (typeof after.personId === "string") return after.personId; // undo of a delete carries the old row
  const ref = personRefOf(after);
  if (!ref) throw new Error("tenure: create needs personRef, personQid or personId");
  const ext = await tx.externalId.findUnique({ where: { system_value: ref }, select: { entityType: true, entityId: true } });
  if (!ext || ext.entityType !== "person") throw new Error(`person_unresolved: no person mapped to ${ref.system} ${ref.value}`);
  return ext.entityId;
}

export const tenureApplier: EntityApplier = {
  inputKeys: ["personQid", "personRef", "label"], // label: what the reviewer reads

  async load(tx, id) {
    const t = await tx.tenure.findUnique({ where: { id }, select: OWN });
    if (!t) return null;
    // The source's id of the term lets undo of an undone create restore the mapping.
    const ext = await tx.externalId.findFirst({ where: { entityType: "tenure", entityId: id }, select: { system: true, value: true } });
    return {
      personId: t.personId, positionId: t.positionId, startDate: ymd(t.startDate), endDate: t.endDate ? ymd(t.endDate) : null,
      startDateApproximate: t.startDateApproximate, mechanism: t.mechanism, partyName: t.partyName, termNo: t.termNo,
      ...(!ext ? {} : ext.system === "wikidata-stmt" ? { statementId: ext.value } : { externalRef: ext }),
    };
  },

  async apply(tx, p, meta) {
    // Story 8.4: a Source-written Tenure carries its Source and, after a fetch-and-compare, when it was checked.
    // sourceUpdatedAt stays null: the Wikidata feed reads no per-statement change date (story 8.4, Open Question 4).
    const prov = { sourceId: meta.sourceId, ...(meta.checkedAt ? { lastCheckedAt: meta.checkedAt } : {}), ...(meta.sourceUrl ? { sourceUrl: meta.sourceUrl } : {}) };
    const after = p.after as Fields;
    if (p.op === "create") {
      if (typeof after.positionId !== "string") throw new Error("tenure: create needs positionId");
      const startDate = date(after.startDate), endDate = date(after.endDate) ?? null;
      if (!startDate) throw new Error("tenure: create needs startDate");
      assertTenureDates(startDate, endDate);
      const row = await tx.tenure.create({ data: {
        personId: await personFor(tx, after), positionId: after.positionId, startDate, endDate,
        startDateApproximate: after.startDateApproximate === true, mechanism: typeof after.mechanism === "string" ? after.mechanism : null,
        partyName: typeof after.partyName === "string" ? after.partyName : null, termNo: typeof after.termNo === "number" ? after.termNo : null, ...prov,
      }, select: SELECT });
      const ref = typeof after.statementId === "string" ? { system: "wikidata-stmt", value: after.statementId } : after.externalRef as { system: string; value: string } | undefined;
      if (ref) await tx.externalId.create({ data: { entityType: "tenure", entityId: row.id, system: ref.system, value: ref.value } });
      return { entityId: row.id, afterCommit: publish("upsert", row) };
    }
    if (!p.entityId) throw new Error(`tenure: ${p.op} needs an entityId`);
    if (p.op === "delete") {
      // Portfolio rows cascade with their Tenure: undo them first, so each removal is recorded (Story 9.4).
      const held = await tx.portfolio.count({ where: { tenureId: p.entityId } });
      if (held) throw new Error(`tenure: not deleted, it has ${held} portfolio row(s): undo those first`);
      await tx.tenure.delete({ where: { id: p.entityId } });
      return { entityId: p.entityId, afterCommit: publish("delete", { id: p.entityId }) };
    }
    if (p.op !== "close" && p.op !== "update") throw new Error(`tenure: op ${p.op} not supported`);
    const allowed = p.op === "close" ? ["endDate", "label"] : ["startDate", "endDate", "startDateApproximate", "partyName", "label"];
    const unknown = Object.keys(after).filter((k) => !allowed.includes(k));
    if (unknown.length) throw new Error(`tenure: ${p.op} cannot write ${unknown.join(", ")}`);
    if (p.op === "close" && typeof after.endDate !== "string") throw new Error("tenure: close needs endDate");
    const current = await tx.tenure.findUniqueOrThrow({ where: { id: p.entityId }, select: SELECT });
    const data: Prisma.TenureUncheckedUpdateInput = { ...prov };
    // A proposal approved days later carries its old run start: never move a newer check date backwards.
    const prevChecked = (await tx.tenure.findUnique({ where: { id: p.entityId }, select: { lastCheckedAt: true } }))?.lastCheckedAt;
    if (meta.checkedAt && prevChecked && prevChecked > meta.checkedAt) delete data.lastCheckedAt;
    if ("startDate" in after) data.startDate = date(after.startDate) ?? undefined;
    if ("endDate" in after) data.endDate = date(after.endDate);
    if ("startDateApproximate" in after) data.startDateApproximate = after.startDateApproximate === true;
    if ("partyName" in after) data.partyName = typeof after.partyName === "string" ? after.partyName : null;
    assertTenureDates(data.startDate as Date | undefined ?? current.startDate, "endDate" in data ? (data.endDate as Date | null) : current.endDate);
    const row = await tx.tenure.update({ where: { id: p.entityId }, data, select: SELECT });
    return { entityId: row.id, afterCommit: publish("upsert", row) };
  },
};
