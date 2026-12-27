import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { revalidateFrontend } from "@/lib/frontend-revalidate";
import { createLogger } from "@/lib/observability/logger";
import { dropSearchDocs } from "@/lib/search/drop";
import { FACT_ENTITIES, type FactEntity, wholeRow } from "./suppression";

// Story 8.6 (D14, P5): the writer side of Suppression. One plain function per action, so the admin API and later the
// error-report flow (13.5) share it. Nothing here returns Fact content: a hidden Fact must not leak through its own hiding.

const log = createLogger("suppression-admin");

/** 400: the Fact reference or field cannot be hidden; the message says why. */
export class SuppressionInvalid extends Error { name = "SuppressionInvalid"; }
/** 409: that Fact (entity, id, field) is already hidden. */
export class SuppressionConflict extends Error { name = "SuppressionConflict"; }
/** 404: no such Suppression. */
export class SuppressionNotFound extends Error { name = "SuppressionNotFound"; }

export type FactRef = { entityType: FactEntity; field: string; entityId: string };

const REF = /^([A-Za-z]+)\.([A-Za-z0-9_*]+)#([\w.:-]{1,64})$/;

/** `Entity.field#id` (P5); field `*` is the whole row. Checks the entity and field too. */
export function parseFactRef(ref: string): FactRef {
  const m = REF.exec(ref.trim());
  if (!m) throw new SuppressionInvalid("Reference must look like Entity.field#id, e.g. Person.photoUrl#clx123 or Tenure.*#clx456");
  const [, entityType, field, entityId] = m;
  assertHideable(entityType, field);
  // Fields that hide the whole row are stored as "*", so two hides of the same thing cannot coexist (409) and one
  // Unhide always shows the row again.
  return { entityType: entityType as FactEntity, field: wholeRow(entityType, field) ? "*" : field, entityId };
}

export function assertHideable(entityType: string, field: string): asserts entityType is FactEntity {
  if (!(FACT_ENTITIES as readonly string[]).includes(entityType)) {
    throw new SuppressionInvalid(`${entityType} is not a Fact entity (one of: ${FACT_ENTITIES.join(", ")})`);
  }
  if (field === "*") return;
  const model = Prisma.dmmf.datamodel.models.find((x) => x.name === entityType);
  const f = model?.fields.find((x) => x.name === field);
  if (!f) throw new SuppressionInvalid(`${entityType} has no field ${field}`);
  if (f.kind === "object") {
    const fk = f.relationFromFields?.[0];
    throw new SuppressionInvalid(`${entityType}.${field} is a relation: hide ${f.type} itself${fk ? `, or ${entityType}.${fk}` : ""}`);
  }
}

const refOf = (s: { entityType: string; field: string; entityId: string }) => `${s.entityType}.${s.field}#${s.entityId}`;
const delegate = (e: FactEntity) =>
  (prisma as unknown as Record<string, { findUnique(a: { where: { id: string }; select: { id: true } }): Promise<unknown> }>)[e[0].toLowerCase() + e.slice(1)];

export async function createSuppression(input: { ref: string; reason: string; noticeRef?: string | null; userId: string }) {
  const { entityType, field, entityId } = parseFactRef(input.ref);
  const noticeRef = input.noticeRef || null;
  let row;
  try {
    row = await prisma.$transaction(async (tx) => {
      const s = await tx.suppression.create({ data: { entityType, entityId, field, reason: input.reason, noticeRef, createdBy: input.userId } });
      await tx.entityEvent.create({ data: {
        entityType, entityId, eventType: "suppression.created", source: "admin",
        payload: { ref: refOf(s), field, reason: s.reason, noticeRef, suppressionId: s.id },
      } });
      return s;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new SuppressionConflict(`${refOf({ entityType, field, entityId })} is already hidden`);
    throw e;
  }
  void revalidateFrontend(); // not awaited: the hide never waits for Vercel
  // Open Question 2: a Suppression may predate its row; the screen warns instead of refusing. null: lookup failed.
  const entityFound = await delegate(entityType).findUnique({ where: { id: entityId }, select: { id: true } }).then((r) => !!r, () => null);
  // After the commit and outside it: the hide already holds in the API, the index drop only clears stale text.
  await dropSearchDocs(entityType, entityId).catch((e: Error) => log.error("search drop failed", { ref: refOf(row), error: e.message }));
  return { ...row, ref: refOf(row), entityFound };
}

/** Deleting is the undo (Open Question 1): the AuditLog and EntityEvent keep the history. */
export async function deleteSuppression(id: string, userId: string) {
  const s = await prisma.suppression.findUnique({ where: { id } });
  if (!s) throw new SuppressionNotFound();
  await prisma.$transaction(async (tx) => {
    // deleteMany: a concurrent delete makes this 0, reported as not found rather than a 500.
    const { count } = await tx.suppression.deleteMany({ where: { id } });
    if (!count) throw new SuppressionNotFound();
    await tx.entityEvent.create({ data: {
      entityType: s.entityType, entityId: s.entityId, eventType: "suppression.deleted", source: "admin",
      payload: { ref: refOf(s), field: s.field, reason: s.reason, noticeRef: s.noticeRef, suppressionId: s.id, deletedBy: userId },
    } });
  });
  void revalidateFrontend();
  return { ...s, ref: refOf(s) };
}

export async function listSuppressions(q: { entityType?: FactEntity; limit: number; offset: number }) {
  const where = q.entityType ? { entityType: q.entityType } : {};
  const [rows, total] = await prisma.$transaction([
    prisma.suppression.findMany({ where, orderBy: { createdAt: "desc" }, take: q.limit, skip: q.offset }),
    prisma.suppression.count({ where }),
  ]);
  return { data: rows.map((s) => ({ ...s, ref: refOf(s) })), total, limit: q.limit, offset: q.offset };
}
