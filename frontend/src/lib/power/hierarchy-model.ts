import type { LinkId } from "@/data/hierarchy-links";
import type { HierarchyNode, HierarchyView } from "@/types/views/hierarchy";

// Who is above and below whom, with no React and no requests (redesign phase 4a).

const find = (nodes: HierarchyNode[], id: string) => nodes.find((n) => n.id === id);

/** The people above, top first. The first step up goes to `via` when that person really is above, else to the default. */
export function chainOf(nodes: HierarchyNode[], id: string, via?: string | null): HierarchyNode[] {
  const chain: HierarchyNode[] = [];
  const seen = new Set([id]);
  let up = find(nodes, id)?.up ?? [];
  let next = up.find((u) => u.id === via) ?? up[0];
  while (next && !seen.has(next.id)) {
    const above = find(nodes, next.id);
    if (!above) break;
    seen.add(above.id);
    chain.unshift(above);
    up = above.up;
    next = up[0];
  }
  return chain;
}

/** The people directly below, one group for each reason, in the order of the view. */
export function underOf(nodes: HierarchyNode[], id: string): { link: LinkId; nodes: HierarchyNode[] }[] {
  const groups = new Map<LinkId, HierarchyNode[]>();
  for (const n of nodes) {
    const link = n.up.find((u) => u.id === id)?.link;
    if (link) groups.set(link, [...(groups.get(link) ?? []), n]);
  }
  return Array.from(groups, ([link, list]) => ({ link, nodes: list }));
}

export type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || null;

/** Who the address asks for. Somebody who is not in the chart (a wrong link, or a term that ended) opens it at the top. */
export function parseAt(params: Params, nodes: HierarchyNode[]): { at: string; via: string | null; notice: "unknown" | null } {
  const [asked, via] = [one(params.at), one(params.via)];
  const node = asked ? find(nodes, asked) : undefined;
  if (!node) return { at: nodes[0]?.id ?? "", via: null, notice: asked && nodes.length ? "unknown" : null };
  return { at: node.id, via: node.up.some((u) => u.id === via) ? via : null, notice: null };
}

export function hierarchyHref({ chart, code, at, via }: { chart: HierarchyView["chart"]; code?: string | null; at?: string | null; via?: string | null }): string {
  const q = new URLSearchParams();
  if (chart !== "union") q.set("chart", chart);
  for (const [k, v] of Object.entries({ code, at, via })) if (v) q.set(k, v);
  return `/power/hierarchy${q.size ? `?${q}` : ""}`;
}

/** People whose name, office and ministries hold every word asked; matches on the name come first. */
export function findPeople(q: string, nodes: HierarchyNode[], limit = 8): HierarchyNode[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const all = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  const found = nodes.filter((n) => all([n.name, n.office, ...n.ministries].join(" ")));
  return [...found.filter((n) => all(n.name ?? "")), ...found.filter((n) => !all(n.name ?? ""))].slice(0, limit);
}
