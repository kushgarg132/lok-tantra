import type { PositionLayer, Provenance } from "../provenance";

/** A Person field with its own Source; provenance is null for a seeded value nobody has checked. */
export type SourcedField<T> = { value: T; provenance: Provenance | null };

export type PersonTenure = {
  id: string;
  title: string;
  institution: string;
  layer: PositionLayer;
  party: string | null;
  termNo: number | null;
  startDate: string; // YYYY-MM-DD
  startDateApproximate: boolean;
  endDate: string | null; // null = in office
  stale: boolean; // in office, but not confirmed within the limits of shared/freshness.ts
  provenance: Provenance | null;
};

/** `sources`: one per Source behind the joined terms; empty for the party table, which has none. */
export type PersonPartySpell = { id: string; party: string; from: string; fromApproximate: boolean; to: string | null; sources: Provenance[] };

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
};
