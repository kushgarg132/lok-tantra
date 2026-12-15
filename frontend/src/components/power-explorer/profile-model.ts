// Pure helpers of the profile sheet (Story 2.1). Layout is chosen by entity kind only: nothing here reads the party.
import { t } from "@/lib/i18n";
import type { GraphNodeData } from "@/types/power-explorer";

/** The open profile: an Office/Institution (by Position or Institution id) or a Person. */
export interface ProfileRef {
  kind: "office" | "person";
  id: string;
}

export type SectionId = "career" | "powers" | "accountability";

/** Body sections in their fixed order (AC 5): an Office or Institution has Office Powers only. */
export const sectionsFor = (kind: "office" | "institution" | "person"): SectionId[] =>
  kind === "person" ? ["career", "powers", "accountability"] : ["powers"];

/** Provenance line (AC 4); the source is unknown until the route answers. */
export const profileProvenance = (source: string | null, date: string) =>
  t("profile.provenance", { date, source: source ?? t("profile.loading") });

/** The profile a Focused node opens (Decision 1): an office node's id is its Position id. */
export const profileTarget = (node: GraphNodeData): ProfileRef =>
  node.type === "person" ? { kind: "person", id: node.id } : { kind: "office", id: node.positionId ?? node.id };

/** The graph node a profile belongs to (a Person through the Office they occupy); null when it left the graph. */
export function nodeFor(p: ProfileRef, nodes: GraphNodeData[]): GraphNodeData | null {
  const match = p.kind === "office"
    ? (n: GraphNodeData) => n.type !== "person" && (n.positionId ?? n.id) === p.id
    : (n: GraphNodeData) => (n.type === "person" ? n.id : n.personId) === p.id;
  return nodes.find(match) ?? null;
}

/** After a graph reload: a Person profile always stays; an Office profile only while its node is in the graph. */
export const keepProfile = (p: ProfileRef, nodes: GraphNodeData[]) => p.kind === "person" || nodeFor(p, nodes) !== null;

export interface ProfileHeader {
  title: string;
  glyph: "person" | "office" | "institution";
  photoUrl: string | null;
  /** The "Held by" row of an occupied Office (AC 5). */
  holder: { personId: string; name: string } | null;
}

/** Sheet header from a graph node: the node itself, or (kind "person") the Person occupying it. */
export function headerFrom(node: GraphNodeData, kind: ProfileRef["kind"]): ProfileHeader {
  if (kind === "person" || node.type === "person") {
    const own = node.type === "person";
    return { title: (own ? node.label : node.occupantName) ?? node.label, glyph: "person", photoUrl: node.photoUrl, holder: null };
  }
  const holder = node.personId && node.occupantName ? { personId: node.personId, name: node.occupantName } : null;
  return { title: node.label, glyph: node.type, photoUrl: null, holder };
}
