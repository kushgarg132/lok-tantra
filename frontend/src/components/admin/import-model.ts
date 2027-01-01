import { apiFetch } from "@/lib/api/client";
import { MAX_IMPORT_BYTES, type ImportAccepted, type ImportAdapter, type ImportListResponse, type ImportRun } from "@/types/import";

// Manual import (Story 8.8): the API calls and texts of ImportAdmin, kept apart so they test without a DOM.

export const PAGE = 20;
const BASE = "/api/admin/imports";

export interface ImportForm { adapter: string; url: string; key: string; file: File | null }

/** `accept` of the file input: ".json,.csv". */
export const acceptOf = (a?: ImportAdapter) => (a?.importTypes ?? []).map((t) => `.${t}`).join(",");

/** What stops the upload before it is sent, or null. The API checks everything again. */
export function formError(f: ImportForm, a?: ImportAdapter): string | null {
  if (!a) return "Choose a source.";
  if (!f.file) return "Choose a file.";
  if (f.file.size > MAX_IMPORT_BYTES) return "The file is over 20 MB.";
  if (a.needsKey && !f.key.trim()) return `Key is required: ${a.keyHint}`;
  return null;
}

export function upload(f: ImportForm) {
  const body = new FormData();
  body.set("adapter", f.adapter);
  body.set("url", f.url.trim());
  if (f.key.trim()) body.set("key", f.key.trim());
  body.set("file", f.file!);
  // No content-type here: the browser adds it with the multipart boundary.
  return apiFetch<ImportAccepted>(BASE, { method: "POST", headers: { "x-loktantra-import": "1" }, body });
}

export const listAdapters = () => apiFetch<{ data: ImportAdapter[] }>(`${BASE}/adapters`);
export const listImports = (offset = 0) => apiFetch<ImportListResponse>(`${BASE}?limit=${PAGE}&offset=${offset}`);

export const acceptedText = (r: ImportAccepted) => `Queued: ${r.proposals} proposed change(s) for ${r.adapter}. Refresh the list to see the result.`;

export const sizeText = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

export const statusText = (r: Pick<ImportRun, "status" | "heldReason">) => (r.heldReason ? `${r.status}: ${r.heldReason}` : r.status);

// Hand entry (Story 13.6, D21): one breaking change typed in a form. It is sent as a one-entry `hand-entry` import file,
// so the backend's checks, Review Queue, applier and undo are those of an uploaded file (docs/etl-pipelines.md).

export type HandEntryOp = "addTenure" | "endTenure" | "addVacancy" | "endVacancy";
export interface HandEntryForm { op: HandEntryOp; office: string; qid: string; name: string; personId: string; date: string; url: string }
export const HAND_ENTRY_OPS: Record<HandEntryOp, { label: string; date: string; person: boolean }> = {
  addTenure:  { label: "New holder takes office", date: "Start date", person: true },
  endTenure:  { label: "Holder leaves office", date: "End date", person: true },
  addVacancy: { label: "Office falls vacant", date: "Vacant from", person: false },
  endVacancy: { label: "Vacancy filled", date: "Filled on", person: false },
};

/** What stops the entry before it is sent, or null. The API checks everything again. */
export function handEntryError(f: HandEntryForm): string | null {
  if (!f.office.trim()) return "Office key is required.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return `${HAND_ENTRY_OPS[f.op].date} is required.`;
  if (HAND_ENTRY_OPS[f.op].person && !f.personId.trim() && !f.name.trim()) return "Give a person id, or a name.";
  if (f.op === "endTenure" && !f.personId.trim() && !f.qid.trim()) return "Give a person id, or a Wikidata QID and a name.";
  if (!f.url.trim()) return "Source URL is required.";
  return null;
}

/** The `hand-entry` file of one entry. */
export function handEntryFile(f: HandEntryForm): { entries: Record<string, unknown>[] } {
  const office = f.office.trim();
  const person = f.personId.trim() ? { personId: f.personId.trim() } : { ...(f.qid.trim() ? { wikidata: f.qid.trim() } : {}), name: f.name.trim() };
  const entry = {
    addTenure: { op: f.op, office, person, startDate: f.date },
    endTenure: { op: f.op, office, person, endDate: f.date },
    addVacancy: { op: f.op, office, startsOn: f.date },
    endVacancy: { op: f.op, office, endsOn: f.date },
  }[f.op];
  return { entries: [entry] };
}

/** Sends the entry as an import; each entry gets its own key, since a file is a delta (no 80% check on hand-entry). */
export function submitHandEntry(f: HandEntryForm, now = Date.now()) {
  const file = new File([JSON.stringify(handEntryFile(f))], "hand-entry.json", { type: "application/json" });
  return upload({ adapter: "hand-entry", url: f.url, key: `hand-${now}`, file });
}
