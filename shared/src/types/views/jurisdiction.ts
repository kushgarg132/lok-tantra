import type { Provenance } from "../provenance";

/** The sitting member of a seat, with the Source of their Tenure. */
export type SeatHolder = {
  tenureId: string; // the Fact reference of an error report (Story 13.5): Tenure.personId#<tenureId>
  person: { id: string; name: string; slug: string }; // slug: /p/<slug>
  party: string | null;
  since: string; // YYYY-MM-DD
  stale: boolean; // not confirmed within the limits of shared/freshness.ts
  provenance: Provenance | null;
};

/**
 * A Lok Sabha or Rajya Sabha seat. `unknown`: no sitting member and no open Vacancy on record (shown as "not available",
 * never as vacant). A Rajya Sabha seat number is our own slot, so it is not part of the view.
 */
export type Seat = { id: string; constituency: { code: string; name: string; reservation: string | null } | null } & (
  | { state: "held"; holder: SeatHolder }
  | { state: "vacant"; since: string; stale: boolean; provenance: Provenance | null } // from the open Vacancy row
  | { state: "unknown" }
);

/** GET /api/views/jurisdiction/:code (Story 8.15): the props of /place/[code], and of /me for `IN`. */
export type JurisdictionView = {
  code: string; // P7: IN, IN-RJ, PC-IN-RJ-<no>
  name: string;
  kind: string; // JurisdictionKind
  reservation: string | null; // PC only: GEN | SC | ST
  parent: { code: string; name: string } | null;
  children: { code: string; name: string; kind: string }[]; // by name
  lokSabha: Seat[]; // a State's seats by constituency name, or a PC's own seat
  rajyaSabha: Seat[]; // members by name, then vacant, then unknown seats
};
