import type { Provenance } from "../provenance";
import type { CandidateList } from "./candidacy";
import type { OfficeHolder, OfficeView } from "./office";

/** The sitting member of a seat, with the Source of their Tenure. */
export type SeatHolder = {
  tenureId: string; // the Fact reference of an error report (Story 13.5): Tenure.personId#<tenureId>
  person: { id: string; name: string; slug: string }; // slug: /p/<slug>
  party: string | null;
  since: string; // YYYY-MM-DD
  sinceApproximate: boolean;
  stale: boolean; // not confirmed within the limits of shared/freshness.ts
  provenance: Provenance | null;
};

/**
 * A Lok Sabha, Rajya Sabha or Legislative Assembly seat. `unknown`: no sitting member and no open Vacancy on record (shown as "not available",
 * never as vacant). A Rajya Sabha seat number is our own slot, so it is not part of the view.
 */
export type Seat = { id: string; constituency: { code: string; name: string; reservation: string | null } | null } & (
  | { state: "held"; holder: SeatHolder }
  | { state: "vacant"; since: string; stale: boolean; provenance: Provenance | null } // from the open Vacancy row
  | { state: "unknown" }
);

/**
 * A State-level Office of the place page (Story 9.12), or one of the three of a District (Story 11.6). `governor` is also a Lieutenant Governor or an Administrator;
 * `minister` has many holders. Without a sourced holder `holders` is empty: "not available", or vacant with `vacancy`.
 */
export type PlaceOffice = {
  id: string; // Position id: /o/<id>
  title: string;
  role: "governor" | "chief-minister" | "minister" | "speaker" | "deputy-speaker" | "chief-justice" | "chief-secretary" | "dgp" | "state-election-commissioner"
    | "collector" | "district-police" | "principal-judge";
  holders: OfficeHolder[];
  vacancy: OfficeView["vacancy"];
};

/** GET /api/views/jurisdiction/:code?on= (Stories 8.15, 9.12, 11.6): the props of /place/[code], and of /me for `IN`. */
export type JurisdictionView = {
  code: string; // P7: IN, IN-RJ, LGD-<code>, PC-IN-RJ-<no>, AC-IN-RJ-<no>
  name: string;
  kind: string; // JurisdictionKind
  reservation: string | null; // PC: GEN | SC | ST; AC: also BL | SANGHA (Sikkim)
  parent: { code: string; name: string } | null;
  children: { code: string; name: string; kind: string }[]; // by name
  leadership: PlaceOffice[]; // in the order of `role` above; empty for a place that is not a State, UT or District
  government: PlaceOffice[]; // of a District: its State's Governor and Chief Minister; empty for any other place
  lokSabha: Seat[]; // a State's or District's seats by constituency name, or a PC's own seat
  rajyaSabha: Seat[]; // members by name, then vacant, then unknown seats
  assembly: Seat[]; // an Assembly Constituency's own seat (Story 10.2), or a District's by name; empty for any other place
  constituenciesProvenance: Provenance | null; // of a District: where the list of its constituencies comes from (Story 11.2)
  candidates: CandidateList | null; // an Assembly Constituency's (Story 10.11); null: none on record, or another kind of place
};
