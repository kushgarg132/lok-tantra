import type { SourceAdapter } from "../types";

// Every adapter the worker schedules (Story 5.2). Story 5.4 adds `wikidata-offices`.
export const ADAPTERS: readonly SourceAdapter[] = [];

const byId = new Map(ADAPTERS.map((a) => [a.id, a]));
if (byId.size !== ADAPTERS.length) throw new Error("duplicate SourceAdapter id in ADAPTERS");

export const adapterById = (id: string): SourceAdapter | undefined => byId.get(id);
