/**
 * States and Union Territories whose High Court has its principal seat in another one. The catalogue keeps a court's
 * Offices under the principal seat only (Story 9.1, D-5). Value: the court's part of the catalogue key `hc.<court>.*`.
 * Source: `highCourtsDetail[].states` in backend/prisma/seed.ts (the /judiciary page's table), as Jurisdiction codes.
 * shortcut: today's courts only; add dates when a page must show an earlier court (Telangana before 2019, say).
 */
export const SHARED_HIGH_COURT: Record<string, string> = {
  "IN-GA": "bombay", "IN-DH": "bombay",
  "IN-AN": "calcutta",
  "IN-NL": "gauhati", "IN-MZ": "gauhati", "IN-AR": "gauhati",
  "IN-LA": "jammu-kashmir-ladakh",
  "IN-LD": "kerala",
  "IN-PY": "madras",
  "IN-PB": "punjab-haryana", "IN-HR": "punjab-haryana",
};
