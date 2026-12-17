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
