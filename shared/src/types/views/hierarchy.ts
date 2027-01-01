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
  /** The place this person heads, when it has a chart (a State) or a page (a District) of its own. */
  place?: { code: string; name: string };
  /** Somebody is on record, but the State's District officers are not named yet. */
  withheld?: boolean;
}
/** GET /api/views/hierarchy?chart=union|courts|india and /api/views/hierarchy/state/:code */
export interface HierarchyView {
  /** "india": the Union chart with the Secretaries, the Supreme Court's judges and the head of every State, each leading to that State's chart. */
  chart: "union" | "courts" | "state" | "india"; title: string; nodes: HierarchyNode[];
  /** State chart: its District officers are not named until a sample of them was checked (Story 11.3). */
  districtsGated?: boolean;
}
