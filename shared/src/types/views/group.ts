import type { Provenance } from "../provenance";
import type { OfficeHolder } from "./office";

/** `council`: a council of ministers, by IN or a State code. `offices`: one Office of every State. `mps`: a House or a State. `party`: a party's MPs. */
export const GROUP_KINDS = ["council", "offices", "mps", "party"] as const;
export type GroupKind = (typeof GROUP_KINDS)[number];

/** The only sort keys (CV-FR-15). Declared cases are never a key, a column or a field here (P6). */
export const GROUP_SORT_KEYS = ["name", "party", "constituency", "tenure", "assets", "attendance"] as const;
export type GroupSortKey = (typeof GROUP_SORT_KEYS)[number];
/** `-` in front: descending. A row without the value is always last. */
export type GroupSort = GroupSortKey | `-${GroupSortKey}`;

/** One term, or an Office nobody is on record for: `vacancy` from an open Vacancy row, else "not available". */
export type GroupRow = {
  id: string; // Tenure id, or the Position id without a holder
  office: { id: string; title: string };
  place: { code: string; name: string; parent: string | null } | null; // null for the Union
  holder: OfficeHolder | null;
  vacancy: { since: string; stale: boolean; provenance: Provenance | null } | null;
  /** From the Person's affidavit, with its link; null: not available. */
  assets: { total: number; year: number; sourceUrl: string | null } | null;
  /** The latest House on record; null: not available or not reported. */
  attendance: { percent: number; legislature: string; provenance: Provenance | null } | null;
};

/** GET /api/groups/:kind/:id (Story 12.8): the props of /groups/[kind]/[id]. */
export type GroupView = {
  kind: GroupKind;
  id: string;
  title: string;
  /** The default order: by rank then name, by name, or by State. */
  order: "protocol" | "name" | "place";
  sort: GroupSort | null; // null: the default order
  /** Keys at least one row has a value for, without the one all rows of the group share. */
  sortKeys: GroupSortKey[];
  held: number; // rows with a holder, in the whole group
  /** Offices of a council with no holder on record; how many people that is, we do not know. */
  missing: string[];
  data: GroupRow[];
  total: number;
  limit: number;
  offset: number;
};
