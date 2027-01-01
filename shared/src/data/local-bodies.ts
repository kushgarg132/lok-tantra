/** Towns whose municipality has a head on record, seeded by backend/prisma/seed-local-bodies.ts. */
// shortcut: a hand-kept list that also holds the PIN codes; move both to a table when a whole State is loaded.
export interface LocalBody {
  /** ULB-<State>-<NAME>. */
  code: string;
  name: string;
  /** The District it lies in, LGD-<code>. */
  district: string;
  /** The head's title in that State's law. */
  head: string;
  /** PIN codes of its post offices. A PIN area also takes in villages outside the town. */
  pins: readonly string[];
}

export const LOCAL_BODIES: readonly LocalBody[] = [
  { code: "ULB-IN-RJ-ABU-ROAD", name: "Abu Road Nagar Palika", district: "LGD-115", head: "Chairperson", pins: ["307026"] },
];

export const headKey = (code: string) => `local.${code}.head`;
