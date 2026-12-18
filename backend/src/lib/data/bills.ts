import { prisma } from "@/lib/db";
import { loadSuppressions, notHidden, withSuppression } from "@/lib/data/suppression";
import type { BillsViewItem } from "@/types/views/bills";

// Bills for the Parliament tab of /democracy-live (Story 5.8, AC 5): each with its source link and last-updated date,
// read from the latest DataProvenance row the updater wrote for it.

export const BILLS_VIEW_LIMIT = 50;
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** The newest bills (by introduction), hidden ones left out, with their provenance. */
export async function getBillsView(limit = BILLS_VIEW_LIMIT): Promise<BillsViewItem[]> {
  const s = await loadSuppressions(["Bill"]);
  const rows = withSuppression(s, "Bill", await prisma.bill.findMany({
    where: notHidden(s, "Bill"), orderBy: [{ introducedOn: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }], take: limit,
    select: { id: true, title: true, type: true, introducedIn: true, introducedOn: true, status: true, summary: true, ministry: true },
  }));
  if (!rows.length) return [];
  const prov = await prisma.dataProvenance.findMany({
    where: { entityType: "bill", entityId: { in: rows.map((b) => b.id) } },
    select: { entityId: true, fetchedAt: true, rawData: true, source: { select: { name: true, publisher: true, url: true } } },
  });
  const latest = new Map<string, (typeof prov)[number]>();
  for (const p of prov) { const cur = latest.get(p.entityId); if (!cur || p.fetchedAt > cur.fetchedAt) latest.set(p.entityId, p); }
  return rows.map((b) => {
    const p = latest.get(b.id);
    const itemUrl = (p?.rawData as { sourceUrl?: unknown } | null)?.sourceUrl;
    return {
      ...b, introducedOn: ymd(b.introducedOn),
      source: p ? { publisher: p.source.publisher ?? p.source.name, url: typeof itemUrl === "string" ? itemUrl : p.source.url } : null,
      lastUpdated: p ? p.fetchedAt.toISOString() : null,
    };
  });
}
