// Story 8.4 (P1, D11, V8): where a Fact came from and when it was checked. Dates are ISO 8601.
// The frontend never computes or guesses these dates.

/** `Position.layer` / `Position.tier` (Story 8.3, Prisma enums PositionLayer / PositionTier). */
export type PositionLayer = "UNION" | "PARLIAMENT" | "STATE" | "DISTRICT" | "LOCAL_BODY";
export type PositionTier = "A" | "B";

export type Provenance = {
  source: { id: string; publisher: string; url: string; licence: string };
  sourceUpdated: string | null; // ISO 8601; null when the Source publishes no change date
  lastChecked: string; // ISO 8601
};

type FieldSource = { sourceId: string; sourceUpdated: string | null; lastChecked: string };

/** `Person.fieldProvenance` (JSON): per-field Source and dates; `photo` adds the image licence, author and file page (V8). */
export type FieldProvenance = {
  name?: FieldSource;
  dateOfBirth?: FieldSource;
  lokSabhaTerms?: FieldSource;
  party?: FieldSource;
  photo?: FieldSource & { licence: string; author: string | null; url: string };
};
