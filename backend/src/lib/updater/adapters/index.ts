import type { SourceAdapter } from "../types";

// Every adapter the worker schedules (Story 5.2). Story 5.4 adds `wikidata-offices`.
export const ADAPTERS: readonly SourceAdapter[] = [];

if (new Set(ADAPTERS.map((a) => a.id)).size !== ADAPTERS.length) throw new Error("duplicate SourceAdapter id in ADAPTERS");
