import { checkAdapter } from "../contract";
import type { SourceAdapter } from "../types";
import { sansadLs } from "./sansad-ls";
import { wikidataOffices } from "./wikidata-offices";

// Every adapter the worker schedules (Story 5.2).
export const ADAPTERS: readonly SourceAdapter[] = [wikidataOffices, sansadLs];

if (new Set(ADAPTERS.map((a) => a.id)).size !== ADAPTERS.length) throw new Error("duplicate SourceAdapter id in ADAPTERS");
ADAPTERS.forEach(checkAdapter);
