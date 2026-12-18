import { prisma } from "@/lib/db";
import { loadSuppressions } from "@/lib/data/suppression";
import { freshness, type Freshness } from "@shared/freshness";
import { copy } from "@shared/copy";
import type { PositionLayer, PositionTier, Provenance } from "@/types/provenance";

// Story 8.4 (P1, AC 6): Provenance objects for Facts, and their freshness from the Position's Layer and Tier.

type SourceRow = { id: string; name: string; publisher: string | null; url: string; licence: string | null; permissionStatus: string };

/**
 * P1 Provenance, or null when the Fact has no Source or was never checked (hand-entered or seeded rows): callers show
 * copy.notAvailable then. A Source whose permission is unknown makes no licence claim (CV-PRD 6.4).
 */
export function buildProvenance(src: SourceRow | null, sourceUpdatedAt: Date | null, lastCheckedAt: Date | null, itemUrl?: string | null): Provenance | null {
  if (!src || !lastCheckedAt) return null;
  // Only a Source whose terms allow use (open, or written permission granted) makes a licence claim (CV-PRD 6.4).
  const licence = ["open", "granted"].includes(src.permissionStatus) && src.licence ? src.licence : copy.licenceNotStated;
  return {
    // itemUrl: the row's own document (Story 9.2), e.g. the PIB release of a hand entry.
    source: { id: src.id, publisher: src.publisher ?? src.name, url: itemUrl || src.url, licence },
    sourceUpdated: sourceUpdatedAt ? sourceUpdatedAt.toISOString() : null,
    lastChecked: lastCheckedAt.toISOString(),
  };
}

/** One query for many Tenures: provenance plus freshness (§6.3) per Tenure id. Unknown and hidden (Story 8.5) ids are absent. */
export async function tenureProvenance(tenureIds: string[], now = new Date()) {
  const out = new Map<string, { provenance: Provenance | null; freshness: Freshness }>();
  if (!tenureIds.length) return out;
  const s = await loadSuppressions(["Tenure"]);
  const rows = await prisma.tenure.findMany({
    where: { id: { in: tenureIds } },
    select: {
      id: true, sourceUpdatedAt: true, lastCheckedAt: true, sourceUrl: true,
      source: { select: { id: true, name: true, publisher: true, url: true, licence: true, permissionStatus: true } },
      position: { select: { layer: true, tier: true } },
    },
  });
  for (const t of rows) {
    if (s.has("Tenure", t.id)) continue;
    if (!t.position.layer || !t.position.tier) throw new Error(`Position of Tenure ${t.id} has no layer/tier (Story 8.3 backfill)`);
    out.set(t.id, {
      provenance: buildProvenance(t.source, t.sourceUpdatedAt, t.lastCheckedAt, t.sourceUrl),
      freshness: freshness(t.position.layer as PositionLayer, t.position.tier as PositionTier, t.lastCheckedAt, now),
    });
  }
  return out;
}
