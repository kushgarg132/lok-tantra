import type { Rule } from "../types";
import { day } from "./tenure";

// Constitution Bench judgment rules (Story 5.11). They see the listing's values; the applier checks again what AI filled.

export const caseRules: Rule[] = [
  (p) => (typeof p.after.benchSize === "number" && p.after.benchSize < 5 ? "bench_below_five" : null),
  (p, { now }) => { const d = day(p.after.dateDecided); return d && d > now ? "date_future" : null; },
  (p) => { const d = day(p.after.dateDecided); return d && typeof p.after.year === "number" && d.getUTCFullYear() !== p.after.year ? "year_mismatch" : null; },
];
