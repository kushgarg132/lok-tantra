/** Towns whose municipality has a head on record, seeded by backend/prisma/seed-local-bodies.ts. */
// shortcut: a hand-kept list that also holds the PIN codes; move both to a table when a whole State is loaded.
export interface LocalBody {
  /** ULB-<State>-<NAME>. */
  code: string;
  name: string;
  /** The District it lies in, LGD-<code>. */
  district: string;
  /** The head's title. In Rajasthan "Chairperson" is the law's word for the head of a Nagar Palika and of a Nagar Parishad. */
  head: string;
  /** PIN codes of its post offices. A PIN area also takes in villages outside the town. */
  pins: readonly string[];
}

export const LOCAL_BODIES: readonly LocalBody[] = [
  { code: "ULB-IN-RJ-ABU-ROAD", name: "Abu Road Nagar Palika", district: "LGD-115", head: "Chairperson", pins: ["307026"] },
  { code: "ULB-IN-RJ-SIROHI", name: "Sirohi Nagar Parishad", district: "LGD-115", head: "Chairperson", pins: ["307001"] },
  { code: "ULB-IN-RJ-SHEOGANJ", name: "Sheoganj Nagar Palika", district: "LGD-115", head: "Chairperson", pins: ["307027"] },
  { code: "ULB-IN-RJ-PINDWARA", name: "Pindwara Nagar Palika", district: "LGD-115", head: "Chairperson", pins: ["307022"] },
  { code: "ULB-IN-RJ-MOUNT-ABU", name: "Mount Abu Nagar Palika", district: "LGD-115", head: "Chairperson", pins: ["307501"] },
  { code: "ULB-IN-RJ-MANDAR", name: "Mandar Nagar Palika", district: "LGD-115", head: "Chairperson", pins: ["307513"] },
];

export const headKey = (code: string) => `local.${code}.head`;
