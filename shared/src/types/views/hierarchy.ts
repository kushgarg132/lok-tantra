import type { BasisId, LinkId } from "@/data/hierarchy-links";
import type { Photo } from "@/types/photo";

/** One office, or one of the many holders of an office. */
export interface HierarchyNode {
  /** An office's own id ("pm", "hc.delhi"), or the Tenure id of one of many holders. */
  id: string;
  office: string;
  /** Null when no holder is on our record. */
  name: string | null;
  slug: string | null;
  photo: Photo | null;
  ministries: string[];
  since: string | null;
  sourceUrl: string | null;
  /** Who stands above, and why. The first is the default chain; empty at the top. */
  up: { id: string; link: LinkId; basis: BasisId }[];
}
/** GET /api/views/hierarchy?chart=union|courts and /api/views/hierarchy/state/:code */
export interface HierarchyView { chart: "union" | "courts" | "state"; title: string; nodes: HierarchyNode[] }
