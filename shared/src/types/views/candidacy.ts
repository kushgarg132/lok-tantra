import type { Provenance } from "../provenance";

/** An election as a page names it (Story 10.11). `type`: "lok_sabha" | "assembly"; another value is shown as it is stored. */
export type ElectionRef = { year: number; type: string; kind: string }; // kind: general | bye

/** What the Source gives for one candidacy; null: not known yet, or hidden. */
export type CandidateFigures = {
  id: string; // CandidateRecord id
  party: string | null;
  votes: number | null;
  voteShare: number | null; // percent of the valid votes
  result: string | null; // "won" | "lost"; another value is shown as text, never read as one of these
  provenance: Provenance | null;
};

/** A candidate of a constituency; `person` is null for a row that names nobody. */
export type Candidate = CandidateFigures & { person: { name: string; slug: string } | null };

/** The latest election on record for a constituency: by votes, then by name. */
export type CandidateList = ElectionRef & { declared: boolean; candidates: Candidate[] };

/** One declared case, word for word: an allegation, not a finding. Rendered only by the AffidavitCases component (P6). */
export type AffidavitCaseView = { id: string; text: string; sections: string | null; status: string | null };

export type PersonAffidavit = {
  id: string;
  totalAssets: number | null; // rupees, as declared
  totalLiabilities: number | null;
  education: string | null;
  filingUrl: string | null;
  /** `count` as declared, 0 included; null: not known, hidden, or without a filing to link to. */
  declaredCases: { count: number; cases: AffidavitCaseView[] } | null;
  provenance: Provenance | null;
};

/** `affidavit` null: none on record, which says nothing about what was declared. */
export type PersonCandidacy = CandidateFigures & {
  election: ElectionRef;
  constituency: { code: string; name: string };
  affidavit: PersonAffidavit | null;
};
