"use client";

import { useState } from "react";
import { acceptedText, HAND_ENTRY_OPS, handEntryError, submitHandEntry, type HandEntryForm as Form, type HandEntryOp } from "./import-model";
import { errorText } from "./suppression-model";

// Hand entry (Story 13.6, D21): one breaking change with its Source URL, without writing a file. Several entries of one
// document, a past term's end date or a Secretary's department: upload a hand-entry file below instead.

const input = "w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500";
const label = "block text-xs text-slate-400 mb-1";
const EMPTY: Form = { op: "addTenure", office: "", qid: "", name: "", personId: "", date: "", url: "" };

export function HandEntryForm() {
  const [form, setForm] = useState<Form>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const op = HAND_ENTRY_OPS[form.op];
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setNotice(null);
    const problem = handEntryError(form);
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      setNotice(acceptedText(await submitHandEntry(form)));
      setForm({ ...EMPTY, op: form.op });
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} aria-labelledby="he-title" className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
      <h2 id="he-title" className="text-sm font-semibold text-slate-300">Hand entry</h2>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label htmlFor="he-op" className={label}>Change</label>
          <select id="he-op" value={form.op} onChange={(e) => setForm({ ...form, op: e.target.value as HandEntryOp })} className={input}>
            {Object.entries(HAND_ENTRY_OPS).map(([k, o]) => <option key={k} value={k}>{o.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="he-office" className={label}>Office (catalogue key)</label>
          <input id="he-office" required maxLength={200} value={form.office} onChange={set("office")} placeholder="union.prime-minister" className={`${input} font-mono`} />
        </div>
        {op.person && (
          <>
            <div>
              <label htmlFor="he-qid" className={label}>Person: Wikidata QID</label>
              <input id="he-qid" maxLength={20} value={form.qid} onChange={set("qid")} placeholder="Q123" className={`${input} font-mono`} />
            </div>
            <div>
              <label htmlFor="he-name" className={label}>Person: name (with the QID)</label>
              <input id="he-name" maxLength={200} value={form.name} onChange={set("name")} className={input} />
            </div>
            <div>
              <label htmlFor="he-person" className={label}>or a stored person id</label>
              <input id="he-person" maxLength={64} value={form.personId} onChange={set("personId")} className={`${input} font-mono`} />
            </div>
          </>
        )}
        <div>
          <label htmlFor="he-date" className={label}>{op.date}</label>
          <input id="he-date" type="date" required value={form.date} onChange={set("date")} className={input} />
        </div>
        <div className="md:col-span-2">
          <label htmlFor="he-url" className={label}>Source URL (the official document: PIB release, gazette, notification)</label>
          <input id="he-url" type="url" required maxLength={500} value={form.url} onChange={set("url")} placeholder="https://" className={input} />
        </div>
      </div>
      <button type="submit" disabled={busy} className="rounded-md bg-amber-600 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-amber-500 disabled:opacity-50">
        {busy ? "Sending…" : "Enter change"}
      </button>
      <div role="status" aria-live="polite" className="text-sm">
        {error && <p className="text-red-400">{error}</p>}
        {notice && <p className="text-emerald-400">{notice}</p>}
      </div>
    </form>
  );
}
