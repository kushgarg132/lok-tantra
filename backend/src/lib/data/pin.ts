import { prisma } from "@/lib/db";
import { buildProvenance } from "@/lib/data/provenance";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import type { PinLookupResult } from "@/types/people-search";

export const PIN = /^[1-9]\d{5}$/;

/**
 * The Lok Sabha constituencies a PIN area lies in, largest part first (Story 12.10). Approximate: the user picks the right
 * one. An unknown PIN gives no results. Lok Sabha only: no PIN map of Assembly Constituencies, and Districts come with Epic 11.
 */
export async function lookupPin(pin: string, now = new Date()): Promise<PinLookupResult> {
  const s = await loadSuppressions(["Jurisdiction"]);
  const place = { id: true, code: true, name: true } as const;
  const rows = await prisma.pinCodeConstituency.findMany({
    where: { pinCode: { code: pin }, jurisdiction: { OR: [{ validTo: null }, { validTo: { gt: now } }] } },
    orderBy: [{ share: "desc" }, { jurisdictionId: "asc" }],
    select: { share: true, lastCheckedAt: true, source: true, jurisdiction: { select: { ...place, kind: true, parent: { select: place } } } },
  });
  const results = rows.flatMap((r) => {
    const j = withSuppression(s, "Jurisdiction", r.jurisdiction);
    if (!j?.name) return [];
    const parent = j.parent && withSuppression(s, "Jurisdiction", j.parent);
    return [{ code: j.code, name: j.name, kind: j.kind, share: r.share, parent: parent?.name ? { code: parent.code, name: parent.name } : null }];
  });
  const first = results.length ? rows[0] : null;
  return { pin, approximate: true, results, total: rows.length, message: results.length ? null : "No constituency on record for this PIN code.",
    provenance: first && buildProvenance(first.source, null, first.lastCheckedAt) };
}
