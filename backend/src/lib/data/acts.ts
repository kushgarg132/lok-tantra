import { prisma } from "@/lib/db";
import { loadSuppressions, notHidden, withSuppression } from "@/lib/data/suppression";
import type { ActCard } from "@/types/views/acts";

/** GET /views/acts (Story 5.9): newest Acts first, with the source link and last-updated date of their latest DataProvenance row. */
export async function getActsView(limit: number, offset: number): Promise<{ acts: ActCard[]; total: number }> {
  const s = await loadSuppressions(["Act"]);
  const where = notHidden(s, "Act");
  const [rows, total] = await prisma.$transaction([
    prisma.act.findMany({ where, select: { id: true, title: true, year: true, enactedOn: true, summary: true }, orderBy: [{ enactedOn: "desc" }, { id: "asc" }], take: limit, skip: offset }),
    prisma.act.count({ where }),
  ]);
  const visible = withSuppression(s, "Act", rows);
  const prov = visible.length ? await prisma.dataProvenance.findMany({
    where: { entityType: "act", entityId: { in: visible.map((a) => a.id) } },
    select: { entityId: true, fetchedAt: true, rawData: true, source: { select: { name: true, publisher: true, url: true } } },
    orderBy: { fetchedAt: "desc" },
  }) : [];
  const latest = new Map<string, (typeof prov)[number]>();
  for (const p of prov) { const cur = latest.get(p.entityId); if (!cur || p.fetchedAt > cur.fetchedAt) latest.set(p.entityId, p); }
  const acts = visible.map((a) => {
    const p = latest.get(a.id);
    const itemUrl = (p?.rawData as { sourceUrl?: unknown } | null)?.sourceUrl;
    return {
      id: a.id, title: a.title, year: a.year, enactedOn: a.enactedOn.toISOString().slice(0, 10), summary: a.summary ?? null,
      source: p ? { url: typeof itemUrl === "string" && itemUrl ? itemUrl : p.source.url, publisher: p.source.publisher ?? p.source.name, lastUpdated: p.fetchedAt.toISOString() } : null,
    };
  });
  return { acts, total };
}
