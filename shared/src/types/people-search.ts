import type { Provenance } from "./provenance";

// Story 12.1: wire shapes of GET /api/search?type=people and GET /api/places/lookup?q=.

export interface PersonHit {
  id: string;
  /** For /p/<slug> (personSlug). */
  slug: string;
  name: string;
  /** The alias that matched, when it is not the name itself (a Hindi or other spelling). */
  matched: string | null;
  designation: string | null;
  state: string | null;
}

export interface PlaceHit {
  /** P7 code, for /place/<code>. */
  code: string;
  name: string;
  kind: "INDIA" | "STATE" | "DISTRICT" | "AC" | "PC" | "LOCAL";
  /** The alias that matched, when it is not the name or the code. */
  matched: string | null;
  parent: { code: string; name: string } | null;
}

export interface HitPage<T> {
  query: string;
  results: T[];
  total: number;
  limit: number;
  offset: number;
}

export type PeopleSearchResult = HitPage<PersonHit> & { type: "people" };
export type PlaceLookupResult = HitPage<PlaceHit>;

/** GET /api/places/lookup?pin= (Story 12.10): where a PIN area lies, by area; never certain. */
export interface PinLookupResult {
  pin: string;
  approximate: true;
  /** Largest part first; `share` is a percent of the PIN area. Empty for a PIN not on record, with a `message`. */
  results: (Omit<PlaceHit, "matched"> & { share: number })[];
  /** How many constituencies the PIN area lies in, with those we may not name. */
  total: number;
  message: string | null;
  provenance: Provenance | null;
}
