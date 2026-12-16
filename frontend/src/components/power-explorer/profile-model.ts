// Pure helpers of the profile sheet (Story 2.1). Layout is chosen by entity kind only: nothing here reads the party.
import { t, type MessageKey } from "@/lib/i18n";
import type { GraphNodeData, OfficeProfile, PowerStatement } from "@/types/power-explorer";
import { basisReference } from "./citation-model";

/** The open profile: an Office/Institution (by Position or Institution id) or a Person. */
export interface ProfileRef {
  kind: "office" | "person";
  id: string;
  /** Open at this snap instead of half (a career tap minimizes to peek, Story 2.2 Decision 4). */
  snap?: "peek";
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

const MECHANISM: Record<string, MessageKey> = {
  elected: "profile.mechanism.elected",
  appointed: "profile.mechanism.appointed",
  succeeded: "profile.mechanism.succeeded",
  reshuffled: "profile.mechanism.reshuffled",
};

/** Plain label of a Tenure's transition mechanism (Story 2.2 AC 2). */
export function mechanismLabel(m: string | null): string {
  const s = m?.trim().replace(/_/g, " ") ?? "";
  if (!s) return t("profile.mechanism.none");
  const key = MECHANISM[s.toLowerCase()];
  return key ? t(key) : s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * The date a career tap loads (AC 4). A year-only start is stored as a placeholder day (e.g. 1977-01-01) that can
 * fall before the Tenure began, so load 31 December of that year, or the end date when that comes first.
 */
export function careerDate(x: { startDate: string; endDate: string | null; startDateApproximate: boolean }): string {
  if (!x.startDateApproximate) return x.startDate;
  const yearEnd = `${x.startDate.slice(0, 4)}-12-31`;
  return x.endDate !== null && x.endDate < yearEnd ? x.endDate : yearEnd;
}

/**
 * Note under a single-Tenure Career Path (AC 7); null otherwise. Active = same inclusive ends as the backend's
 * `isActiveOn` (backend/src/lib/data/tenure-rules.ts): start <= date and (no end or end >= date). YYYY-MM-DD compare.
 */
export function careerNote(tenures: { startDate: string; endDate: string | null }[], date: string): string | null {
  if (tenures.length !== 1) return null;
  const [x] = tenures;
  const active = x.startDate <= date && (x.endDate === null || x.endDate >= date);
  return t(active ? "profile.career.onlyCurrent" : "profile.career.only");
}

/** Label of a power that no Article grants (Story 2.3 AC 4); null for a constitutional one. */
export const basisLabel = (basis: PowerStatement["basis"]): string | null =>
  basis === "constitution" ? null : t(basis === "statute" ? "profile.basis.statute" : "profile.basis.convention");

/** Subheader under "Powers & Responsibilities" (AC 7): the whole basis ("Articles 74 to 75"), else the basis of its powers, else the basis text ("Preamble"). */
export function primaryBasis(office: Pick<OfficeProfile, "constitutionalArticles" | "constitutionalBasisText" | "powers">): string | null {
  const text = office.constitutionalBasisText;
  if (text && office.constitutionalArticles.length > 0) return basisReference(text);
  const other = office.powers.find((p) => p.basis !== "constitution");
  return other ? basisLabel(other.basis) : text;
}
