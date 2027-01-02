import bodies from "./local-bodies.json";

/** Towns whose municipality has a head on record, seeded by backend/prisma/seed-local-bodies.ts. */
// shortcut: a hand-kept list that also holds the PIN codes; move both to a table when it is edited more than a few times a year.
export interface LocalBody {
  /** ULB-<State>-<NAME>, with the District when two towns share a name. */
  code: string;
  name: string;
  /** The District it lies in, LGD-<code>. */
  district: string;
  /** The head's title. In Rajasthan "Chairperson" is the law's word for the head of a Nagar Palika and of a Nagar Parishad. */
  head: string;
  /** PIN codes of its post offices; empty when not found yet, and only the main ones for a large city. A PIN area also takes in villages outside the town. */
  pins: readonly string[];
}

export const LOCAL_BODIES: readonly LocalBody[] = bodies;

export const headKey = (code: string) => `local.${code}.head`;
