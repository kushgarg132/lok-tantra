import type { Photo } from "../photo";

/** A Lok Sabha constituency to pick; `mp` is who sits for it now, null when vacant, unknown or hidden. */
export interface AreaChoice { code: string; name: string; state: string; mp: string | null; vacant: boolean }

export interface AreaCard {
  role: "mp" | "mla" | "cm" | "governor" | "local";
  /** The office as our record names it ("Lieutenant Governor of Delhi"). */
  title: string;
  /** `unpublished`: MLAs before COVERAGE_PUBLIC. `choose`: after it, a Lok Sabha constituency has several MLAs. */
  status: "held" | "vacant" | "unknown" | "unpublished" | "choose";
  name: string | null;
  slug: string | null;
  party: string | null;
  photo: Photo | null;
  since: string | null; // YYYY-MM-DD; null when we only know it roughly
  sourceUrl: string | null;
}

/** GET /api/views/area?pin=|pc=|state=|q= (or pin and pc: the one picked from its choices) : one constituency gives cards, several give choices, none gives neither. */
export interface AreaView {
  states: { code: string; name: string }[];
  choices: AreaChoice[];
  /** The PIN code also lies in a constituency we cannot show, so even one choice is only a choice. */
  partial: boolean;
  place: { code: string; name: string; state: string; stateCode: string } | null;
  cards: AreaCard[];
}
