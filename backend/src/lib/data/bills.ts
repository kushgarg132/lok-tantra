import { prisma } from "@/lib/db";
import { loadSuppressions, notHidden, withSuppression } from "@/lib/data/suppression";
import type { BillsViewItem } from "@/types/views/bills";

// Bills for the Parliament tab of /democracy-live (Story 5.8, AC 5): each with its source link and last-updated date,
// read from the latest DataProvenance row the updater wrote for it.

export const BILLS_VIEW_LIMIT = 50;
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** The newest bills (by introduction), hidden ones left out (hidden fields null), with their provenance. */
export async function getBillsView(limit = BILLS_VIEW_LIMIT): Promise<BillsViewItem[]> {
  const s = await loadSuppressions(["Bill"]);
  const rows = withSuppression(s, "Bill", await prisma.bill.findMany({
    where: notHidden(s, "Bill"), orderBy: [{ introducedOn: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }], take: limit,
    select: { id: true, title: true, type: true, introducedIn: true, introducedOn: true, status: true, summary: true, ministry: true },
  }));
  if (!rows.length) return [];
  const ids = rows.map((b) => b.id);
  const [prov, ai] = await Promise.all([
    // The latest row per bill only (review patch 10).
    prisma.dataProvenance.findMany({
      where: { entityType: "bill", entityId: { in: ids } }, distinct: ["entityId"], orderBy: [{ entityId: "asc" }, { fetchedAt: "desc" }],
      select: { entityId: true, fetchedAt: true, rawData: true, source: { select: { name: true, publisher: true, url: true } } },
    }),
    // A summary is labelled AI-assisted only when it came through the feed's reviewed AI field (Story 5.7), not seeded text.
    prisma.changeProposal.findMany({
      where: { entityType: "bill", entityId: { in: ids }, aiGenerated: true, status: { in: ["APPROVED", "AUTO_APPLIED"] } }, select: { entityId: true },
    }),
  ]);
  const latest = new Map<string, (typeof prov)[number]>();
  for (const p of prov) if (!latest.has(p.entityId)) latest.set(p.entityId, p);
  const aiIds = new Set(ai.map((a) => a.entityId));
  return rows.map((b) => {
    const p = latest.get(b.id);
    const itemUrl = (p?.rawData as { sourceUrl?: unknown } | null)?.sourceUrl;
    return {
      ...b, introducedOn: ymd(b.introducedOn), summaryAi: b.summary != null && aiIds.has(b.id),
      source: p ? { publisher: p.source.publisher ?? p.source.name, url: typeof itemUrl === "string" ? itemUrl : p.source.url } : null,
      lastUpdated: p ? p.fetchedAt.toISOString() : null,
    };
  });
}
