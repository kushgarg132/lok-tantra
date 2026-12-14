/** GET /api/views/parties: the props of the parties page (Story 6.4). */

export interface PartyCard {
  id: string;
  name: string;
  abbreviation: string;
  color: string;
  type: string;
  history: string | null;
  founded: number | null;
  president: string | null;
  ideology: string[];
  /** Seats in the Lok Sabha and Rajya Sabha, as stored (JSON column). */
  currentSeats: { ls?: number; rs?: number } | null;
}

export interface IdeologyPositionView {
  id: string;
  position: string;
  parties: string[];
  description: string;
}

export interface PartiesView {
  parties: PartyCard[];
  ideologySpectrum: IdeologyPositionView[];
}
