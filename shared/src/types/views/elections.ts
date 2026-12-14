/** GET /api/views/elections: the props of the elections page (Story 6.4). */

export interface PartyResult { party: string; color: string; seats: number; voteShare: number | null }
export interface ElectionHistoryItem { year: number; totalSeats: number; majorWinner: string; majorSeats: number; turnout: number }
export interface PartyYearRow { year: number; seats: number; voteShare: number }
export interface StateResult {
  state: string; code: string; seats: number; dominant: string; dominantColor: string;
  dominantSeats: number; alliance: "NDA" | "INDIA" | "Other"; turnout: number;
  ndaSeats: number; indiaSeats: number; otherSeats: number;
}
export interface AssemblyElection {
  state: string; year: number; totalSeats: number;
  winner: string; winnerColor: string; winnerSeats: number;
  runnerUp: string; runnerUpSeats: number; turnout: number;
}

export interface ElectionsView {
  /** Year of the latest Lok Sabha election summary (2024 when there is none). */
  latestYear: number;
  /** Lok Sabha party results of latestYear. */
  currentResults: PartyResult[];
  /** Lok Sabha election summaries, oldest first. */
  electionHistory: ElectionHistoryItem[];
  /** Seats and vote share per year for INC, BJP, Left and SP, oldest first. */
  partyHistory: Record<string, PartyYearRow[]>;
  /** 2024 Lok Sabha results per state. */
  stateElectionResults: StateResult[];
  /** State assembly elections, newest first. */
  assemblyElections: AssemblyElection[];
}
