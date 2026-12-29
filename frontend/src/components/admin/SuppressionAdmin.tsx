"use client";

import { useCallback, useEffect, useState } from "react";
import type { SuppressionRow } from "@/types/suppression";
import { createdText, errorText, hide, listHidden, PAGE, prefillRef, unhide, whenText } from "./suppression-model";
import { btn, error as errorCls, input, panel, primary } from "./ui";

// Admin Hide (Story 8.6): hide a Fact by reference, list hidden Facts, unhide (delete).


export function SuppressionTable({ rows, busy, onUnhide }: { rows: SuppressionRow[]; busy?: boolean; onUnhide: (r: SuppressionRow) => void }) {
  if (!rows.length) return <p className="text-sm text-ink-muted">Nothing is hidden.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-ink-muted text-sm">
          <tr>
            <th scope="col" className="text-left font-normal py-2 pr-3">Fact</th><th scope="col" className="text-left font-normal py-2 pr-3">Reason</th>
            <th scope="col" className="text-left font-normal py-2 pr-3">Notice</th><th scope="col" className="text-left font-normal py-2 pr-3">By</th>
            <th scope="col" className="text-left font-normal py-2 pr-3">When</th><th scope="col"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-line align-top">
              <td className="py-2 pr-3 text-sm text-signal break-all">{r.ref}</td>
              <td className="py-2 pr-3 text-ink">{r.reason}</td>
              <td className="py-2 pr-3 text-ink-muted">{r.noticeRef ?? "—"}</td>
              <td className="py-2 pr-3 text-ink-muted text-sm">{r.createdBy}</td>
              <td className="py-2 pr-3 text-ink-muted whitespace-nowrap">{whenText(r.createdAt)}</td>
              <td className="py-2 text-right">
                <button type="button" disabled={busy} onClick={() => onUnhide(r)}
                  className={btn}>
                  Unhide
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SuppressionAdmin() {
  const [rows, setRows] = useState<SuppressionRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [form, setForm] = useState({ ref: "", reason: "", noticeRef: "" });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // One action at a time: every button is disabled while a request is in flight.
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (at: number) => {
    try {
      const r = await listHidden(at);
      setRows(r.data); setTotal(r.total); setOffset(at);
    } catch (e) { setError(errorText(e)); }
  }, []);

  useEffect(() => {
    const ref = prefillRef(new URLSearchParams(window.location.search).get("ref"));
    if (ref) setForm((f) => ({ ...f, ref }));
    void load(0);
  }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null); setNotice(null); setBusy(true);
    try {
      const created = await hide(form);
      setNotice(createdText(created));
      setForm({ ref: "", reason: "", noticeRef: "" });
      await load(0);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  async function onUnhide(r: SuppressionRow) {
    if (!window.confirm(`Unhide ${r.ref}? It shows again at once in the API, and on cached pages within 10 minutes.`)) return;
    if (busy) return;
    setError(null); setNotice(null); setBusy(true);
    try {
      await unhide(r.id);
      setNotice(`Unhidden: ${r.ref}`);
    } catch (err) { setError(errorText(err)); }
    // Reload either way: a 404 means someone else removed it, and the list must not keep a stale row.
    await load(rows?.length === 1 && offset > 0 ? offset - PAGE : offset);
    setBusy(false);
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      <form onSubmit={submit} className={`${panel} grid grid-cols-1 gap-3`}>
        <div>
          <label htmlFor="sup-ref" className="mb-1 block text-sm font-semibold text-ink-muted">Fact reference</label>
          <input id="sup-ref" required maxLength={200} value={form.ref} onChange={(e) => setForm({ ...form, ref: e.target.value })}
            placeholder="Person.photoUrl#clx123" className={`${input} `} aria-describedby="sup-ref-hint" />
          <p id="sup-ref-hint" className="text-sm text-ink-muted mt-1">
            <code>Entity.field#id</code>, e.g. <code>Person.photoUrl#&lt;id&gt;</code> for one field or <code>Person.*#&lt;id&gt;</code> for the whole row.
            Hiding <code>id</code>, <code>name</code>, <code>title</code>, or a Tenure&apos;s <code>startDate</code>, <code>endDate</code>,{" "}
            <code>personId</code> or <code>positionId</code> hides the whole row. <code>photoUrl</code> also hides <code>thumbnailUrl</code>, and a
            foreign key such as <code>partyId</code> also hides the related record shown with it.
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label htmlFor="sup-reason" className="mb-1 block text-sm font-semibold text-ink-muted">Reason</label>
            <input id="sup-reason" required maxLength={500} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className={input} />
          </div>
          <div>
            <label htmlFor="sup-notice" className="mb-1 block text-sm font-semibold text-ink-muted">Notice reference (optional)</label>
            <input id="sup-notice" maxLength={200} aria-describedby="sup-notice-hint" value={form.noticeRef} onChange={(e) => setForm({ ...form, noticeRef: e.target.value })} className={input} />
            <p id="sup-notice-hint" className="text-sm text-ink-muted mt-1">
              For a legal notice or court order, enter its reference here (sender, date, number). Acknowledge it within 72 hours (/takedown).
            </p>
          </div>
        </div>
        <button type="submit" disabled={busy} className={primary}>
          Hide
        </button>
      </form>

      <div role="status" aria-live="polite" className="text-sm">
        {error && <p className={errorCls}>{error}</p>}
        {notice && <p className="text-accent">{notice}</p>}
      </div>

      <section className="grid grid-cols-1 gap-3">
        <h2 className="m-0 text-base font-semibold">Hidden facts{rows && ` (${total})`}</h2>
        {rows && <SuppressionTable rows={rows} busy={busy} onUnhide={onUnhide} />}
        {(total > PAGE || offset > 0) && (
          <div className="flex gap-2 text-sm">
            <button type="button" disabled={busy || offset === 0} onClick={() => load(Math.max(0, offset - PAGE))} className={btn}>Previous</button>
            <button type="button" disabled={busy || offset + PAGE >= total} onClick={() => load(offset + PAGE)} className={btn}>Next</button>
          </div>
        )}
      </section>
    </div>
  );
}
