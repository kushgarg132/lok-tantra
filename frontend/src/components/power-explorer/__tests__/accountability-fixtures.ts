import type { AccountabilityData } from "../accountability-model";

const base = { source: "ADR/MyNeta", electionsSource: "Election Commission of India" };

export const FULL: AccountabilityData = {
  ...base,
  assets: { total: 12345678, affidavitYear: 2024, sourceUrl: "https://myneta.info/x", fetchedAt: "2026-12-01" },
  criminalCases: { count: 2, cases: [{ summary: "IPC 147, 148" }, { summary: "IPC 506" }], affidavitYear: 2024, sourceUrl: null, fetchedAt: "2026-12-01" },
  elections: [{ year: 2024, constituency: "Varanasi", result: "won" }, { year: 2009, constituency: "Vadodara", result: "lost" }],
  electionsUpdatedAt: "2026-11-05",
};

/** Assets only (no cases recorded), elections without a recorded date. */
export const PARTIAL: AccountabilityData = {
  ...base,
  assets: { total: 950000, affidavitYear: 2019, sourceUrl: null, fetchedAt: "2026-10-10" },
  criminalCases: null,
  elections: [{ year: 2019, constituency: "Amethi", result: "lost" }],
  electionsUpdatedAt: null,
};

/** Zero declared cases: data, not missing. */
export const ZERO_CASES: AccountabilityData = {
  ...base, assets: null, elections: [], electionsUpdatedAt: null,
  criminalCases: { count: 0, cases: [], affidavitYear: 2019, sourceUrl: null, fetchedAt: "2026-10-10" },
};

export const MISSING: AccountabilityData = { ...base, assets: null, criminalCases: null, elections: [], electionsUpdatedAt: null };
