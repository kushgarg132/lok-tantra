"use client";

import { focusRing } from "@/components/ui/focus";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { apiFetch } from "@/lib/api/client";
import { errorText, whenText } from "./suppression-model";
import { btn, error as errorCls, h2, input } from "./ui";

// Two records of one human (Story 10.6): the pairs that look alike, a side-by-side check before the merge, and the undo.

interface Alike { id: string; name: string; dateOfBirth: string | null; stateCode: string | null; constituency: string | null }
export interface Duplicates { people: number; duplicates: number; rate: number; groups: { name: string; sameYear: boolean; people: Alike[] }[] }
interface Shown extends Alike {
  party: { name: string } | null;
  tenures: { startDate: string; endDate: string | null; position: { title: string } }[];
  _count: { tenures: number; candidacies: number };
}
export interface Preview { keep: Shown; drop: Shown; blockers: string[] }
export interface Merge { id: string; keptName: string; droppedName: string; mergedAt: string; undoneAt: string | null }

const BASE = "/api/admin/updates";
const day = (d: string | null) => d?.slice(0, 10) ?? "not known";
const place = (p: Alike) => [p.constituency, p.stateCode].filter(Boolean).join(", ") || "no place";

function Card({ title, p }: { title: string; p: Shown }) {
  return (
    <div className="rounded-card border border-line p-3 text-sm text-ink grid grid-cols-1 gap-1 min-w-0">
      <h4 className="text-sm text-ink-muted">{title}</h4>
      <p className="font-semibold text-ink break-words">{p.name}</p>
      <p>Born: {day(p.dateOfBirth)}</p>
      <p>{place(p)}{p.party ? `, ${p.party.name}` : ""}</p>
      <p>Terms: {p._count.tenures}. Candidacies: {p._count.candidacies}.</p>
      <ul className="text-sm text-ink-muted list-disc pl-4">
        {p.tenures.map((t, i) => <li key={i}>{t.position.title}, {day(t.startDate)} to {t.endDate ? day(t.endDate) : "today"}</li>)}
      </ul>
      <p className="text-sm text-ink-muted break-all">{p.id}</p>
    </div>
  );
}

export function MergeCheck({ data, busy, onMerge, onSwap, onCancel }: { data: Preview; busy?: boolean; onMerge: () => void; onSwap: () => void; onCancel: () => void }) {
  return (
    <section aria-label="Check before merging" className="rounded-card border border-signal p-4 grid grid-cols-1 gap-3">
      <div className="grid gap-3 md:grid-cols-2"><Card title="Keep" p={data.keep} /><Card title="Merge into it, then remove" p={data.drop} /></div>
      {data.blockers.length > 0 && <ul role="alert" className="text-sm text-signal list-disc pl-4">{data.blockers.map((b) => <li key={b}>Cannot merge: {b}.</li>)}</ul>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn} disabled={busy || data.blockers.length > 0} onClick={onMerge}>Same person: merge</button>
        <button type="button" className={btn} disabled={busy} onClick={onSwap}>Keep the other one</button>
        <button type="button" className={btn} disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}

export function DuplicateList({ data, busy, onPick }: { data: Duplicates; busy?: boolean; onPick: (keepId: string, dropId: string) => void }) {
  return (
    <div className="grid grid-cols-1 gap-3">
      <p className="text-sm text-ink tabular-nums">
        {data.duplicates} of {data.people} people share a name and birth year with another record ({(data.rate * 100).toFixed(2)}%).
      </p>
      <ul tabIndex={0} aria-label="People who may be recorded twice" className={`grid max-h-[32rem] grid-cols-1 gap-2 overflow-y-auto ${focusRing}`}>
        {data.groups.map((g) => (
          <li key={`${g.people[0].id}-${g.sameYear}`} className="rounded-card border border-line p-3 text-sm text-ink">
            <p className="text-sm text-ink-muted">{g.sameYear ? "Same name and birth year" : "Same name, a birth date is missing"}</p>
            <ul>{g.people.map((p) => <li key={p.id}>{p.name}, born {day(p.dateOfBirth)}, {place(p)}</li>)}</ul>
            <div className="mt-2 flex flex-wrap gap-2">
              {g.people.slice(1).map((p, i) => (
                <button key={p.id} type="button" className={btn} disabled={busy} onClick={() => onPick(g.people[0].id, p.id)}>Compare 1 and {i + 2}<span className="sr-only"> of {g.name}</span></button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MergeTable({ rows, busy, onUndo }: { rows: Merge[]; busy?: boolean; onUndo: (m: Merge) => void }) {
  if (!rows.length) return <p className="text-sm text-ink-muted">No merges yet.</p>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((m) => (
        <li key={m.id} className="py-2 flex flex-wrap items-center gap-3 text-sm text-ink">
          <span>{m.droppedName} merged into {m.keptName}, {whenText(m.mergedAt)}</span>
          {m.undoneAt ? <span className="text-ink-muted">Undone {whenText(m.undoneAt)}</span>
            : <button type="button" className={btn} disabled={busy} aria-label={`Undo the merge of ${m.droppedName}`} onClick={() => onUndo(m)}>Undo</button>}
        </li>
      ))}
    </ul>
  );
}

export function PersonMerge() {
  const [dups, setDups] = useState<Duplicates | null>(null);
  const [merges, setMerges] = useState<Merge[] | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [form, setForm] = useState({ keepId: "", dropId: "" });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [d, m] = await Promise.all([apiFetch<Duplicates>(`${BASE}/duplicates`), apiFetch<{ data: Merge[] }>(`${BASE}/merges?limit=100`)]);
    setDups(d); setMerges(m.data);
  }, []);
  useEffect(() => { load().catch((e: unknown) => setError(errorText(e))); }, [load]);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null); setNotice(null);
    try { await fn(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const post = (path: string, body: object) => apiFetch(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const compare = (keepId: string, dropId: string) => act(async () => { setPreview(await apiFetch<Preview>(`${BASE}/merges/preview?${new URLSearchParams({ keepId, dropId })}`)); });
  const merge = (p: Preview) => act(async () => {
    await post("/merges", { keepId: p.keep.id, dropId: p.drop.id });
    setPreview(null); await load(); setNotice(`${p.drop.name} is merged into ${p.keep.name}. You can undo it below.`);
  });
  const undo = (m: Merge) => act(async () => { await post(`/merges/${encodeURIComponent(m.id)}/undo`, {}); await load(); setNotice(`${m.droppedName} is a separate person again.`); });
  const submit = (e: FormEvent) => { e.preventDefault(); void compare(form.keepId.trim(), form.dropId.trim()); };

  return (
    <section className="grid grid-cols-1 gap-4" aria-labelledby="merge-title">
      <h2 id="merge-title" className={h2}>Same person twice</h2>
      <div aria-live="polite">
        {error && <p role="alert" className={errorCls}>{error}</p>}
        {notice && <p className="text-sm text-accent">{notice}</p>}
      </div>
      {preview && <MergeCheck data={preview} busy={busy} onMerge={() => merge(preview)} onSwap={() => compare(preview.drop.id, preview.keep.id)} onCancel={() => setPreview(null)} />}
      {dups ? <DuplicateList data={dups} busy={busy} onPick={compare} /> : !error && <p className="text-sm text-ink-muted">Loading…</p>}
      <form onSubmit={submit} className="grid gap-3 md:grid-cols-[1fr_1fr_auto] items-end">
        <label className="text-sm text-ink-muted">Id of the person to keep
          <input className={input} required maxLength={64} value={form.keepId} onChange={(e) => setForm({ ...form, keepId: e.target.value })} /></label>
        <label className="text-sm text-ink-muted">Id of the repeated record
          <input className={input} required maxLength={64} value={form.dropId} onChange={(e) => setForm({ ...form, dropId: e.target.value })} /></label>
        <button type="submit" className={btn} disabled={busy}>Compare</button>
      </form>
      <h3 className="m-0 text-base font-semibold">Merges</h3>
      {merges && <MergeTable rows={merges} busy={busy} onUndo={undo} />}
    </section>
  );
}
