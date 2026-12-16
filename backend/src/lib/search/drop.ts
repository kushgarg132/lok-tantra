import { getESClient } from "./client";
import { ALL_INDICES } from "./indices";
import { HIT_ENTITY } from "./retriever";
import type { FactEntity } from "@/lib/data/suppression";

/**
 * Story 8.6: removes the search document of a hidden Fact. ES off (no client): nothing to do. Entities without their own
 * document (Tenure, Position, ...) drop nothing: the retriever's hit filter and the next reindex cover them. A field hide
 * drops the whole document (indexed text cannot lose one field). Unhide needs nothing: the next reindex rebuilds it.
 * Returns the number of documents deleted.
 */
export async function dropSearchDocs(entityType: FactEntity, entityId: string): Promise<number> {
  const client = getESClient();
  if (!client) return 0;
  const ids = HIT_ENTITY.filter(([, e]) => e === entityType).map(([prefix]) => `${prefix}${entityId}`);
  if (!ids.length) return 0;
  // By id across the indices: a document's index is the indexer's business, its id prefix is the shared contract.
  const res = await client.deleteByQuery({
    index: ALL_INDICES, ignore_unavailable: true, allow_no_indices: true, conflicts: "proceed", refresh: true,
    query: { ids: { values: ids } },
  }, { requestTimeout: 5000, maxRetries: 0 }); // the hide is already committed: do not hold the admin request on a slow ES
  return res.deleted ?? 0;
}
