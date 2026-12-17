"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ImportAdapter, ImportRun } from "@/types/import";
import { acceptedText, acceptOf, formError, listAdapters, listImports, PAGE, sizeText, statusText, upload, type ImportForm } from "./import-model";
import { errorText, whenText } from "./suppression-model";

// Manual import (Story 8.8): upload a source file, list the import runs.

const input = "w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500";
const label = "block text-xs text-slate-400 mb-1";
const EMPTY: ImportForm = { adapter: "", url: "", key: "", file: null };

export function ImportTable({ rows }: { rows: ImportRun[] }) {
  if (!rows.length) return <p className="text-sm text-slate-500">No imports yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-slate-500 text-xs">
          <tr>
            {["Source", "File", "Key", "Result", "Started"].map((h) => <th key={h} scope="col" className="text-left font-normal py-2 pr-3">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-slate-800 align-top">
              <td className="py-2 pr-3 text-slate-300">{r.source}</td>
              <td className="py-2 pr-3 text-slate-300 break-all">
                {r.importMeta ? <>{r.importMeta.fileName} <span className="text-slate-500">({sizeText(r.importMeta.size)})</span></> : "—"}
              </td>
              <td className="py-2 pr-3 font-mono text-xs text-slate-400 break-all">{r.importMeta?.key ?? "—"}</td>
              <td className="py-2 pr-3 text-slate-300">
                {statusText(r)}
                {r.status === "held" && <> <Link href="/admin/updates" className="text-sky-400 hover:underline">Review</Link></>}
              </td>
              <td className="py-2 text-slate-500 whitespace-nowrap">{whenText(r.startedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ImportAdmin() {
  const [adapters, setAdapters] = useState<ImportAdapter[]>([]);
  const [rows, setRows] = useState<ImportRun[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [form, setForm] = useState<ImportForm>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const adapter = adapters.find((a) => a.id === form.adapter);

  const load = useCallback(async (at: number) => {
    try {
      const r = await listImports(at);
      setRows(r.data); setTotal(r.total); setOffset(at);
    } catch (e) { setError(errorText(e)); }
  }, []);

  useEffect(() => {
    listAdapters().then((r) => {
      setAdapters(r.data);
      if (r.data.length === 1) setForm((f) => ({ ...f, adapter: r.data[0].id }));
    }).catch((e) => setError(errorText(e)));
    void load(0);
  }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setNotice(null);
    const problem = formError(form, adapter);
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      setNotice(acceptedText(await upload(form)));
      setForm({ ...EMPTY, adapter: form.adapter });
      if (fileRef.current) fileRef.current.value = "";
      await load(0);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={submit} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label htmlFor="imp-adapter" className={label}>Source</label>
            <select id="imp-adapter" required value={form.adapter} onChange={(e) => setForm({ ...form, adapter: e.target.value })} className={input}>
              <option value="">Choose…</option>
              {adapters.map((a) => <option key={a.id} value={a.id}>{a.id}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="imp-file" className={label}>File ({adapter ? adapter.importTypes.join(", ") : "choose a source first"}; at most 20 MB)</label>
            <input id="imp-file" ref={fileRef} type="file" required accept={acceptOf(adapter)} className={input}
              onChange={(e) => setForm({ ...form, file: e.target.files?.[0] ?? null })} />
          </div>
          <div>
            <label htmlFor="imp-url" className={label}>Where the file came from (URL)</label>
            <input id="imp-url" type="url" required maxLength={500} value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })}
              placeholder="https://" className={input} />
          </div>
          <div>
            <label htmlFor="imp-key" className={label}>Key{adapter?.needsKey ? "" : " (optional)"}</label>
            <input id="imp-key" required={adapter?.needsKey} maxLength={200} value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })}
              className={`${input} font-mono`} aria-describedby="imp-key-hint" />
            <p id="imp-key-hint" className="text-xs text-slate-500 mt-1">
              {adapter?.keyHint ?? "Names the document; use the same key each time you import it. Default: the file name."}
            </p>
          </div>
        </div>
        <button type="submit" disabled={busy} className="rounded-md bg-amber-600 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-amber-500 disabled:opacity-50">
          {busy ? "Uploading…" : "Import"}
        </button>
      </form>

      <div role="status" aria-live="polite" className="text-sm">
        {error && <p className="text-red-400">{error}</p>}
        {notice && <p className="text-emerald-400">{notice}</p>}
      </div>

      <section className="space-y-3">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-slate-300">Imports ({total})</h2>
          <button type="button" disabled={busy} onClick={() => load(offset)} className="rounded-sm border border-slate-700 px-2 py-1 text-xs disabled:opacity-40">Refresh</button>
        </div>
        <ImportTable rows={rows} />
        {(total > PAGE || offset > 0) && (
          <div className="flex gap-2 text-xs">
            <button type="button" disabled={busy || offset === 0} onClick={() => load(Math.max(0, offset - PAGE))} className="rounded-sm border border-slate-700 px-2 py-1 disabled:opacity-40">Previous</button>
            <button type="button" disabled={busy || offset + PAGE >= total} onClick={() => load(offset + PAGE)} className="rounded-sm border border-slate-700 px-2 py-1 disabled:opacity-40">Next</button>
          </div>
        )}
      </section>
    </div>
  );
}
