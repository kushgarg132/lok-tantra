/** One node of GET /api/views/power-structure (the props of the power-structure page). */
export interface PowerStructureNode {
  id: string;          // institution slug
  name: string;
  type: string;
  level: string;
  branch: string;
  parent: string | null;   // parent slug
  children: string[];      // child slugs
  powers: string[];
  constitutionalArticle: string | null;
  appointedBy: string | null;
  removableBy: string | null;
  reportsTo: string | null;
}

export interface PowerStructureView {
  nodes: PowerStructureNode[];
}
