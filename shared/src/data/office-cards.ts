// The twelve offices on the Power board (redesign phase 3). Kept apart from the links so any bundle can import it.

/** Equal to Institution.slug. */
export type OfficeId =
  | "president" | "pm" | "council-of-ministers" | "cabinet-secretary" | "attorney-general"
  | "vice-president" | "lok-sabha" | "rajya-sabha"
  | "supreme-court" | "eci" | "cag" | "upsc";
export type BoardColumn = "government" | "parliament" | "watchdogs";

export interface OfficeCard {
  id: OfficeId;
  name: string;
  column: BoardColumn;
  /** Position.title of the person shown on the card. */
  holderTitle: string;
  /** What that person is to a body they head; null when the card is the person's own office. */
  holderRole: string | null;
}

/** In board order. */
export const OFFICE_CARDS: OfficeCard[] = [
  { id: "president", name: "President", column: "government", holderTitle: "President of India", holderRole: null },
  { id: "pm", name: "Prime Minister", column: "government", holderTitle: "Prime Minister of India", holderRole: null },
  { id: "council-of-ministers", name: "Council of Ministers", column: "government", holderTitle: "Prime Minister of India", holderRole: "Led by" },
  { id: "cabinet-secretary", name: "Cabinet Secretary", column: "government", holderTitle: "Cabinet Secretary of India", holderRole: null },
  { id: "attorney-general", name: "Attorney General", column: "government", holderTitle: "Attorney General for India", holderRole: null },
  { id: "vice-president", name: "Vice President", column: "parliament", holderTitle: "Vice President of India", holderRole: null },
  { id: "lok-sabha", name: "Lok Sabha", column: "parliament", holderTitle: "Speaker of the Lok Sabha", holderRole: "Speaker" },
  { id: "rajya-sabha", name: "Rajya Sabha", column: "parliament", holderTitle: "Vice President of India", holderRole: "Chairman" },
  { id: "supreme-court", name: "Supreme Court", column: "watchdogs", holderTitle: "Chief Justice of India", holderRole: "Chief Justice" },
  { id: "eci", name: "Election Commission", column: "watchdogs", holderTitle: "Chief Election Commissioner of India", holderRole: "Chief Election Commissioner" },
  { id: "cag", name: "Comptroller and Auditor General", column: "watchdogs", holderTitle: "Comptroller and Auditor General of India", holderRole: null },
  { id: "upsc", name: "Union Public Service Commission", column: "watchdogs", holderTitle: "Chairman of the Union Public Service Commission", holderRole: "Chairman" },
];

/** The office whose card shows the holder of this Position; the person's own office before a body they head. */
export const officeByTitle = (title: string): OfficeId | null => OFFICE_CARDS.find((c) => c.holderTitle === title)?.id ?? null;
