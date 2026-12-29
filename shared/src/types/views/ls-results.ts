/** The result of one constituency. `votes`, `runnerUp` and `margin` are null when a member was elected unopposed. */
export interface LsSeat {
  state: string; no: number; name: string; winner: string; party: string; votes: number | null;
  runnerUp: string | null; runnerUpParty: string | null; margin: number | null;
}
/** `share`: per cent of all votes in the contested seats, with NOTA. A party without a seat is in no row. */
export interface LsParty { code: string; name: string; seats: number; share: number }
/** The 2024 Lok Sabha election, from the Election Commission's report 33 (backend/scripts/build-ls-2024.ts). */
export interface LsResults { source: { name: string; url: string }; parties: LsParty[]; seats: LsSeat[] }
