import { apiFetch, ApiError } from "@/lib/api/client";
import type { SuppressionCreated, SuppressionInput, SuppressionListResponse, SuppressionRow } from "@/types/suppression";

// Admin Hide (Story 8.6): the API calls and texts of SuppressionAdmin, kept apart so they test without a DOM.

export const PAGE = 50;
const BASE = "/api/admin/suppressions";

/** "Already hidden: Person.*#c1 is already hidden" from the API's `{ error, reason }`. */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    const b = e.body as { error?: string; reason?: string } | null;
    return b?.reason ? `${b.error ?? "Error"}: ${b.reason}` : b?.error ?? e.message;
  }
  return e instanceof Error ? e.message : "Request failed";
}

export const listHidden = (offset = 0) => apiFetch<SuppressionListResponse>(`${BASE}?limit=${PAGE}&offset=${offset}`);

export function hide(input: SuppressionInput) {
  const body: SuppressionInput = { ref: input.ref.trim(), reason: input.reason.trim(), ...(input.noticeRef?.trim() ? { noticeRef: input.noticeRef.trim() } : {}) };
  return apiFetch<SuppressionCreated>(BASE, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

export const unhide = (id: string) => apiFetch<SuppressionRow>(`${BASE}/${encodeURIComponent(id)}`, { method: "DELETE" });

/** Shown after a create whose id has no row yet (Open Question 2). */
export const notFoundWarning = (ref: string) => `Hidden, but no row ${ref.slice(ref.indexOf("#") + 1)} exists yet; the hide applies if it appears.`;

/** `/admin/suppressions?ref=...` prefill (Open Question 6), only if it looks like a reference. */
export const prefillRef = (q: string | null) => (q && /^[A-Za-z]+\.[A-Za-z0-9_*]+#[\w.:-]{1,64}$/.test(q) ? q : "");

/** Notice after a create: a warning only when the row is known to be missing. */
export const createdText = (c: { ref: string; entityFound: boolean | null }) =>
  c.entityFound === false ? notFoundWarning(c.ref) : `Hidden: ${c.ref}`;

/** Admin-facing time, labelled: "2026-12-16 10:00 UTC". */
export const whenText = (iso: string) => `${new Date(iso).toISOString().slice(0, 16).replace("T", " ")} UTC`;
