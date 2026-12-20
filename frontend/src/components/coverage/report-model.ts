import type { MessageKey } from "@/lib/i18n";

/** One thing a reader can say is wrong in a Fact block: its reference (P5 `Entity.field#id`, Story 13.4) and a label. */
export type ReportField = { ref: string; label: string };

export type ReportDraft = { ref: string; value: string; link: string; note: string; website: string };

/** `Entity.field#id`; field `*` is the whole row. */
export const factRef = (entity: string, field: string, id: string) => `${entity}.${field}#${id}`;

/** Same rules as the backend body (routes/reports.ts), so a reader learns what is missing before sending. */
export function draftProblem(d: ReportDraft): MessageKey | null {
  if (!d.value.trim() && !d.note.trim()) return "report.needValueOrNote";
  const link = d.link.trim();
  if (link) {
    try {
      if (!/^https?:$/.test(new URL(link).protocol)) return "report.badLink";
    } catch {
      return "report.badLink";
    }
  }
  return null;
}

/** The JSON body: empty fields left out (an empty link fails the backend's URL check); `website` is the honeypot, sent as typed. */
export function reportBody(d: ReportDraft): Record<string, string> {
  const body: Record<string, string> = { ref: d.ref };
  for (const k of ["value", "link", "note"] as const) if (d[k].trim()) body[k] = d[k].trim();
  if (d.website) body.website = d.website;
  return body;
}

/** What the reader sees for a refused report, by HTTP status. */
export function failureKey(status: number): MessageKey {
  if (status === 400) return "report.failed.invalid";
  if (status === 404) return "report.failed.gone";
  if (status === 409) return "report.failed.cap";
  if (status === 429) return "report.failed.rate";
  if (status === 503) return "report.failed.paused";
  return "report.failed.other";
}

export const statusKey = { open: "report.status.open", accepted: "report.status.accepted", rejected: "report.status.rejected" } as const satisfies Record<string, MessageKey>;
