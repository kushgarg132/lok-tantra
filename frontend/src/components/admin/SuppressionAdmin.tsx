"use client";

import { useCallback, useEffect, useState } from "react";
import type { SuppressionRow } from "@/types/suppression";
import { errorText, hide, listHidden, notFoundWarning, PAGE, prefillRef, unhide } from "./suppression-model";

// Admin Hide (Story 8.6): hide a Fact by reference, list hidden Facts, unhide (delete).

const input = "w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500";

export function SuppressionTable({ rows, busy, onUnhide }: { rows: SuppressionRow[]; busy?: string | null; onUnhide: (r: SuppressionRow) => void }) {
  if (!rows.length) return <p className="text-sm text-slate-500">Nothing is hidden.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-slate-500 text-xs">
          <tr>
            <th scope="col" className="text-left font-normal py-2 pr-3">Fact</th><th scope="col" className="text-left font-normal py-2 pr-3">Reason</th>
            <th scope="col" className="text-left font-normal py-2 pr-3">Notice</th><th scope="col" className="text-left font-normal py-2 pr-3">By</th>
            <th scope="col" className="text-left font-normal py-2 pr-3">When</th><th scope="col"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-slate-800 align-top">
              <td className="py-2 pr-3 font-mono text-xs text-amber-200 break-all">{r.ref}</td>
              <td className="py-2 pr-3 text-slate-300">{r.reason}</td>
              <td className="py-2 pr-3 text-slate-400">{r.noticeRef ?? "—"}</td>
              <td className="py-2 pr-3 text-slate-500 font-mono text-xs">{r.createdBy}</td>
              <td className="py-2 pr-3 text-slate-500 whitespace-nowrap">{new Date(r.createdAt).toISOString().slice(0, 16).replace("T", " ")}</td>
              <td className="py-2 text-right">
                <button type="button" disabled={busy === r.id} onClick={() => onUnhide(r)}
                  className="rounded-md border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:border-amber-500 disabled:opacity-50">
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
  const [rows, setRows] = useState<SuppressionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [form, setForm] = useState({ ref: "", reason: "", noticeRef: "" });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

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
    setError(null); setNotice(null); setBusy("form");
    try {
      const created = await hide(form);
      setNotice(created.entityFound ? `Hidden: ${created.ref}` : notFoundWarning(created.ref));
      setForm({ ref: "", reason: "", noticeRef: "" });
      await load(0);
    } catch (err) { setError(errorText(err)); } finally { setBusy(null); }
  }

  async function onUnhide(r: SuppressionRow) {
    if (!window.confirm(`Unhide ${r.ref}? It shows again at once in the API, and on cached pages within 10 minutes.`)) return;
    setError(null); setNotice(null); setBusy(r.id);
    try {
      await unhide(r.id);
      setNotice(`Unhidden: ${r.ref}`);
      await load(rows.length === 1 && offset > 0 ? offset - PAGE : offset);
    } catch (err) { setError(errorText(err)); } finally { setBusy(null); }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={submit} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
        <div>
          <label htmlFor="sup-ref" className="block text-xs text-slate-400 mb-1">Fact reference</label>
          <input id="sup-ref" required maxLength={200} value={form.ref} onChange={(e) => setForm({ ...form, ref: e.target.value })}
            placeholder="Person.photoUrl#clx123" className={`${input} font-mono`} aria-describedby="sup-ref-hint" />
          <p id="sup-ref-hint" className="text-xs text-slate-500 mt-1">
            <code>Entity.field#id</code>, e.g. <code>Person.photoUrl#&lt;id&gt;</code> for one field or <code>Person.*#&lt;id&gt;</code> for the whole row.
            Hiding <code>name</code>, <code>title</code> or a Tenure&apos;s dates hides the whole row.
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label htmlFor="sup-reason" className="block text-xs text-slate-400 mb-1">Reason</label>
            <input id="sup-reason" required maxLength={500} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className={input} />
          </div>
          <div>
            <label htmlFor="sup-notice" className="block text-xs text-slate-400 mb-1">Notice reference (optional)</label>
            <input id="sup-notice" maxLength={200} value={form.noticeRef} onChange={(e) => setForm({ ...form, noticeRef: e.target.value })} className={input} />
          </div>
        </div>
        <button type="submit" disabled={busy === "form"} className="rounded-md bg-amber-600 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-amber-500 disabled:opacity-50">
          Hide
        </button>
      </form>

      <div role="status" aria-live="polite" className="text-sm">
        {error && <p className="text-red-400">{error}</p>}
        {notice && <p className="text-emerald-400">{notice}</p>}
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-300">Hidden facts ({total})</h2>
        <SuppressionTable rows={rows} busy={busy} onUnhide={onUnhide} />
        {total > PAGE && (
          <div className="flex gap-2 text-xs">
            <button type="button" disabled={offset === 0} onClick={() => load(Math.max(0, offset - PAGE))} className="rounded border border-slate-700 px-2 py-1 disabled:opacity-40">Previous</button>
            <button type="button" disabled={offset + PAGE >= total} onClick={() => load(offset + PAGE)} className="rounded border border-slate-700 px-2 py-1 disabled:opacity-40">Next</button>
          </div>
        )}
      </section>
    </div>
  );
}
