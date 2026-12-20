import type { PositionLayer, PositionTier } from "../provenance";

// Story 8.9 (computation) and 13.1 (GET /api/coverage, the /coverage page): Coverage = Offices with a sourced current
// holder ÷ (Offices − vacant Offices), per Layer, Layer + Tier and State + Layer + Tier.

export interface CoverageFigures {
  positions: number;
  vacant: number;
  covered: number;
  /** covered ÷ (positions − vacant), not rounded; null when there is nothing to cover. */
  coverage: number | null;
}

export interface CoverageReport {
  generatedAt: string;
  layers: (CoverageFigures & { layer: PositionLayer; oldestLastChecked: string | null })[];
  tiers: (CoverageFigures & { layer: PositionLayer; tier: PositionTier })[];
  /** `state` is null for Offices of the whole country. */
  states: (CoverageFigures & { layer: PositionLayer; tier: PositionTier; state: { code: string | null; name: string } | null })[];
}

/** GET /api/coverage: the latest daily snapshot (Story 13.1); `generatedAt` null until the first one is written. */
export type CoverageView = Omit<CoverageReport, "generatedAt"> & { generatedAt: string | null };
