import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { extKey, lookalikes, toCandidates, type PersonRow } from "../match";
import { nameIndex } from "../similar";
import type { PersonHint } from "../types";
import { UNDO_NOTE } from "./types";

/**
 * A run compares its new people with those stored at that moment. Two imports can wait in the queue together, so the
 * comparison is repeated when a create is about to apply (Story 8.13 review): one that now looks like a stored person goes
 * back to review as `possible_duplicate`. A create a human already saw flagged passes. Returns the ids sent back.
 */
export async function flagDuplicates(ids: string[]): Promise<string[]> {
  const rows = (await prisma.changeProposal.findMany({
    where: { id: { in: ids }, entityType: "person", op: "create", appliedAt: null }, select: { id: true, person: true, failedChecks: true, reviewNote: true },
  })).filter((r) => r.person && !r.reviewNote?.startsWith(UNDO_NOTE) && !r.failedChecks.some((c) => c === "possible_duplicate" || c === "exists"));
  if (!rows.length) return [];
  const hints = new Map(rows.map((r) => [r.id, r.person as unknown as PersonHint]));
  const [people, ext] = await Promise.all([
    prisma.person.findMany({ select: { id: true, name: true, dateOfBirth: true, stateCode: true, constituency: true, lokSabhaTerms: true } }) as Promise<PersonRow[]>,
    prisma.externalId.findMany({ where: { entityType: "person", system: { in: Array.from(new Set(Array.from(hints.values(), (h) => h.system))) } }, select: { system: true, value: true, entityId: true } }),
  ]);
  const taken = new Map<string, Set<string>>();
  for (const e of ext) taken.set(e.system, (taken.get(e.system) ?? new Set()).add(e.entityId));
  const mapped = new Set(ext.map((e) => extKey(e.system, e.value)));
  const index = await nameIndex(Array.from(hints.values(), (h) => h.name), people);
  const flagged: string[] = [];
  for (const r of rows) {
    const h = hints.get(r.id)!;
    if (mapped.has(extKey(h.system, h.value))) continue; // the applier refuses it with its own reason
    const same = lookalikes(h, index.near(h.name), taken.get(h.system) ?? new Set(), index.score);
    if (!same.length) continue;
    await prisma.changeProposal.updateMany({ where: { id: r.id, appliedAt: null }, data: {
      status: "NEEDS_REVIEW", failedChecks: [...r.failedChecks, "possible_duplicate"], candidates: toCandidates(h, same, index.score) as unknown as Prisma.InputJsonValue,
      reviewNote: `may be a person already stored: ${same.slice(0, 3).map((p) => p.name).join(", ")}`,
    } });
    flagged.push(r.id);
  }
  return flagged;
}
