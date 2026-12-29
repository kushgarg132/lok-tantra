"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ImportAdapter, ImportRun } from "@/types/import";
import { acceptedText, acceptOf, formError, listAdapters, listImports, PAGE, sizeText, statusText, upload, type ImportForm } from "./import-model";
import { errorText, whenText } from "./suppression-model";
import { btn, error as errorCls, input, label, link, panel, primary } from "./ui";

// Manual import (Story 8.8): upload a source file, list the import runs.

const EMPTY: ImportForm = { adapter: "", url: "", key: "", file: null };

export function ImportTable({ rows }: { rows: ImportRun[] }) {
  if (!rows.length) return <p className="text-sm text-ink-muted">No imports yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-ink-muted text-sm">
          <tr>
            {["Source", "File", "Key", "Result", "Started"].map((h) => <th key={h} scope="col" className="text-left font-normal py-2 pr-3">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-line align-top">
              <td className="py-2 pr-3 text-ink">{r.source}</td>
              <td className="py-2 pr-3 text-ink break-all">
                {r.importMeta ? <>{r.importMeta.fileName} <span className="text-ink-muted">({sizeText(r.importMeta.size)})</span></> : "—"}
              </td>
              <td className="py-2 pr-3 text-sm text-ink-muted break-all">{r.importMeta?.key ?? "—"}</td>
              <td className="py-2 pr-3 text-ink">
                {statusText(r)}
                {r.status === "held" && <> <Link href="/admin/updates" className={link}>Review</Link></>}
              </td>
              <td className="py-2 text-ink-muted whitespace-nowrap">{whenText(r.startedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ImportAdmin() {
  const [adapters, setAdapters] = useState<ImportAdapter[]>([]);
  const [rows, setRows] = useState<ImportRun[] | null>(null);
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
    <div className="grid grid-cols-1 gap-6">
      <form onSubmit={submit} className={`${panel} grid grid-cols-1 gap-3`}>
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
            <input id="imp-file" ref={fileRef} type="file" required accept={acceptOf(adapter)} className={`${input} py-2`}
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
              className={`${input} `} aria-describedby="imp-key-hint" />
            <p id="imp-key-hint" className="text-sm text-ink-muted mt-1">
              {adapter?.keyHint ?? "Names the document; use the same key each time you import it. Default: the file name."}
            </p>
          </div>
        </div>
        <button type="submit" disabled={busy} className={primary}>
          {busy ? "Uploading…" : "Import"}
        </button>
      </form>

      <div role="status" aria-live="polite" className="text-sm">
        {error && <p className={errorCls}>{error}</p>}
        {notice && <p className="text-accent">{notice}</p>}
      </div>

      <section className="grid grid-cols-1 gap-3">
        <div className="flex items-center gap-3">
          <h2 className="m-0 text-base font-semibold">Imports{rows && ` (${total})`}</h2>
          <button type="button" disabled={busy} onClick={() => load(offset)} className={btn}>Refresh</button>
        </div>
        {rows && <ImportTable rows={rows} />}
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
