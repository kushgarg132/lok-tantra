import type { LsParty, LsResults, LsSeat } from "./ls-results";
import type { LsElection } from "@/data/ls-history";
import type { Bonds } from "@/data/electoral-bonds";

export interface PartySeats { name: string; seats: number }

/** GET /api/views/elections/overview: the elections page, without the 543 single results (GET /api/views/elections/seats). */
export interface ElectionsView {
  ls: Omit<LsResults, "seats">;
  /** Who sits in the Rajya Sabha now. `vacant` seats have no member on record; a hidden member is in neither figure. `asOf`: the last check. */
  rs: { parties: PartySeats[]; total: number; vacant: number; asOf: string | null };
  /** The latest general election of each State assembly, by State name. Seats not won in the report we hold are in no row. */
  assemblies: { code: string; state: string; year: number; total: number; parties: PartySeats[]; source: string | null }[];
  history: LsElection[];
  bonds: Bonds;
}

/** A name or party is null when it is hidden; `votes` is null when the winner was unopposed. */
export type LsSeatRow = Omit<LsSeat, "winner" | "party"> & { winner: string | null; party: string | null };
export interface LsSeatPage { items: LsSeatRow[]; total: number }
export type { LsParty };
