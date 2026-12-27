import type { PositionLayer, Provenance } from "../provenance";
import type { PersonCandidacy } from "./candidacy";

/** A Person field with its own Source; provenance is null for a seeded value nobody has checked. */
export type SourcedField<T> = { value: T; provenance: Provenance | null };

export type PersonTenure = {
  id: string;
  positionId: string; // the Office page /o/<positionId> (Story 9.11)
  title: string;
  institution: string;
  layer: PositionLayer;
  party: string | null;
  termNo: number | null;
  startDate: string; // YYYY-MM-DD
  startDateApproximate: boolean;
  /** Computed from a sourced date of birth and the Office's retirement age (Story 9.8); null when not a judge, ended, or no DOB. */
  retiresOn: string | null;
  /** The rule `retiresOn` used: 65 (Supreme Court) or 62 (High Courts). */
  retirementAge: number | null;
  endDate: string | null; // null = in office
  stale: boolean; // in office, but not confirmed within the limits of shared/freshness.ts
  provenance: Provenance | null;
};

/** `sources`: one per Source behind the joined terms; empty for the party table, which has none. */
export type PersonPartySpell = { id: string; party: string; from: string; fromApproximate: boolean; to: string | null; sources: Provenance[] };

export type ActivityKind = "ATTENDANCE_PCT" | "QUESTIONS" | "DEBATES" | "PRIVATE_MEMBER_BILLS";
/** Figures for one legislature and session (Story 8.16). `value` null: not reported, `note` says why (e.g. MINISTER); null `note` too: hidden by an admin. */
export type PersonActivity = {
  legislature: string; // "LS-18"
  session: string; // "term": the House to date
  periodFrom: string | null;
  periodTo: string | null;
  figures: { id: string; kind: ActivityKind; value: number | null; note: string | null }[];
  provenance: Provenance | null;
};

/** GET /api/views/person/:id (Story 8.14). Lists are latest first. */
export type PersonView = {
  id: string;
  slug: string; // canonical /p/<slug>
  name: SourcedField<string>;
  aliases: { name: string; lang: string }[];
  dateOfBirth: SourcedField<string> | null;
  lokSabhaTerms: SourcedField<number[]> | null;
  photo: { url: string; licence: string; author: string | null; page: string } | null; // only with a known licence (V8) and https addresses
  rank: PositionLayer | null; // Layer of the latest Office; null without one
  tenures: PersonTenure[];
  partyHistory: PersonPartySpell[];
  candidacies: PersonCandidacy[]; // Story 10.11
  activity: PersonActivity[]; // empty: none stored (the page tells a House without a feed from a missing import)
};
