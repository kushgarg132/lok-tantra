"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AUDIT_VERDICTS, type AuditSampleList, type AuditSampleRow, type AuditVerdict, type AuditVerdictInput, type DistrictGate } from "@/types/audit-sample";
import { formatDate, safeHref } from "@/components/coverage/format";
import { apiFetch } from "@/lib/api/client";
import { t, type MessageKey } from "@/lib/i18n";
import { DistrictGateList } from "./DistrictGateList";
import { errorText, whenText } from "./suppression-model";
import { btn, error as errorCls, h2, input, link, panel, primary } from "./ui";

// Accuracy audit (Story 13.2): the month's sampled Office Holders, one verdict form each; and the samples of the District
// Audit Gate (Story 11.3), one State at a time.

const PAGE = 30; // one Layer's sample
const BASE = "/api/admin/audit-samples";
const VERDICT: Record<AuditVerdict, string> = { CORRECT: "Correct", WRONG: "Wrong", UNVERIFIED: "Could not verify" };

type Save = (id: string, body: AuditVerdictInput) => Promise<void>;

export function AuditSampleItem({ row, onSave }: { row: AuditSampleRow; onSave: Save }) {
  const c = row.claim;
  const [verdict, setVerdict] = useState<AuditVerdict | null>(row.verdict);
  const [url, setUrl] = useState(c?.secondSourceUrl ?? "");
  const [note, setNote] = useState(c?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  async function save(body: AuditVerdictInput) {
    setBusy(true); setMessage(null);
    try {
      await onSave(row.id, body);
      setMessage({ error: false, text: "Saved." });
    } catch (e) { setMessage({ error: true, text: errorText(e) }); } finally { setBusy(false); }
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!verdict || busy) return;
    void save({ verdict, ...(url.trim() ? { secondSourceUrl: url.trim() } : {}), ...(note.trim() ? { note: note.trim() } : {}) });
  }

  return (
    <li className={`${panel} grid grid-cols-1 gap-3`}>
      <p className="text-sm text-ink-muted">
        {row.layer === "DISTRICT" ? `Drawn ${formatDate(row.drawnAt)}` : row.month} · {t(`coverage.layer.${row.layer}` as MessageKey)} · Tier {row.tier} ·{" "}
        {row.verdict && row.checkedAt ? <span className="text-accent">{VERDICT[row.verdict]}, {whenText(row.checkedAt)}</span> : <span className="text-signal">Not checked</span>}
      </p>
      {c ? (
        <>
          <div className="text-sm text-ink">
            <h3 className="text-base font-semibold text-ink">{c.holderName}</h3>
            <p><a href={`/o/${c.officeId}`} className={link}>{c.office}</a>, since {formatDate(c.startDate)}{c.startDateApproximate ? " (approximate)" : ""}</p>
            <p>Our source: {c.sourceUrl ? <a href={safeHref(c.sourceUrl)} target="_blank" rel="noreferrer" className={link}>{c.sourceUrl}</a> : "hidden"}</p>
          </div>
          <form onSubmit={submit} className="grid grid-cols-1 gap-3">
            <fieldset>
              <legend className="text-sm text-ink-muted mb-1">Verdict<span className="sr-only"> on {c.holderName}</span></legend>
              <div className="flex flex-wrap gap-x-5">
                {AUDIT_VERDICTS.map((v) => (
                  <label key={v} className="flex items-center gap-2 min-h-11 text-sm text-ink">
                    <input type="radio" name={`verdict-${row.id}`} required value={v} checked={verdict === v} onChange={() => setVerdict(v)} className="size-5 accent-accent" />
                    {VERDICT[v]}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="mb-1 block text-sm font-semibold text-ink-muted">
                Second source link{verdict === "UNVERIFIED" ? " (optional)" : ""}
                <input type="url" pattern="[Hh][Tt][Tt][Pp][Ss]?://.+" title="A link that starts with http:// or https://" required={verdict !== "UNVERIFIED"}
                  maxLength={2000} value={url} onChange={(e) => setUrl(e.target.value)} className={`${input} mt-1`} />
              </label>
              <label className="mb-1 block text-sm font-semibold text-ink-muted">
                Note (optional)
                <input maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={`${input} mt-1`} />
              </label>
            </div>
            <button type="submit" disabled={busy} className={primary}>Save<span className="sr-only"> verdict on {c.holderName}</span></button>
          </form>
        </>
      ) : (
        <>
          <p className="text-sm text-ink">Hidden or removed since the draw, so the claim is not shown.</p>
          {!row.verdict && <button type="button" disabled={busy} onClick={() => save({ verdict: "UNVERIFIED" })} className={primary}>Mark as could not verify</button>}
        </>
      )}
      <p role="status" className={`text-sm ${message?.error ? "text-signal": "text-accent"}`}>{message?.text}</p>
    </li>
  );
}

export function AuditSampleAdmin() {
  const [list, setList] = useState<AuditSampleList | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [gates, setGates] = useState<DistrictGate[] | null>(null);
  const [state, setState] = useState<string | null>(null); // null: the monthly draws
  const [drawing, setDrawing] = useState(false);
  const [drawn, setDrawn] = useState<{ error: boolean; text: string } | null>(null);
  const wanted = useRef(state);
  wanted.current = state;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (state) heading.current?.focus(); }, [state]); // the list is below up to 36 States

  const load = useCallback((offset: number) =>
    apiFetch<AuditSampleList>(`${BASE}?limit=${PAGE}&offset=${offset}${state ? `&state=${state}` : ""}`).then(
      (l) => { if (wanted.current === state) { setList(l); setError(null); } }, // a later choice won
      (e: unknown) => { if (wanted.current === state) setError(errorText(e)); }), [state]);
  const loadGates = useCallback(() =>
    apiFetch<{ data: DistrictGate[] }>(`${BASE}/districts`).then((r) => setGates(r.data), (e: unknown) => setDrawn({ error: true, text: errorText(e) })), []);
  useEffect(() => { setList(null); void load(0); }, [load]);
  useEffect(() => { void loadGates(); }, [loadGates]);

  async function draw(code: string) {
    setDrawing(true); setDrawn(null);
    try {
      const r = await apiFetch<{ drawn: number }>(`${BASE}/districts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state: code }) });
      setDrawn({ error: false, text: `${r.drawn} drawn. They are listed below.` });
      if (state === code) void load(0); else setState(code);
      await loadGates();
    } catch (e) { setDrawn({ error: true, text: errorText(e) }); } finally { setDrawing(false); }
  }

  const onSave: Save = async (id, body) => {
    const row = await apiFetch<AuditSampleRow>(`${BASE}/${encodeURIComponent(id)}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    setList((l) => l && {
      ...l, open: l.open - (l.data.some((r) => r.id === id && !r.verdict) ? 1 : 0), data: l.data.map((r) => (r.id === id ? row : r)),
    });
    if (state) void loadGates(); // the last verdict decides the gate
  };

  const go = (offset: number) => { void load(offset).then(() => window.scrollTo(0, 0)); };
  return (
    <div className="grid grid-cols-1 gap-4">
      <section aria-labelledby="gate" className="grid grid-cols-1 gap-3">
        <h2 id="gate" className={h2}>District gate</h2>
        <p className="text-sm text-ink-muted">
          Who runs a State&apos;s Districts is public only while at least 90% of its last fully checked sample (30 holders, or all if fewer) is correct.
          &quot;Could not verify&quot; counts as not correct. Draw once the State&apos;s officers are loaded: those added later are shown without a new check.
        </p>
        {gates ? <DistrictGateList gates={gates} selected={state} busy={drawing} onDraw={draw} onSelect={setState} /> : !drawn && <p className="text-sm text-ink-muted">Loading…</p>}
        <p role="status" className={`text-sm ${drawn?.error ? "text-signal": "text-accent"}`}>{drawn?.text}</p>
      </section>
      <h2 ref={heading} tabIndex={-1} className="scroll-mt-20 text-lg font-semibold text-ink focus:outline-none">{state ? `District samples: ${gates?.find((g) => g.state.code === state)?.state.name ?? state}` : "Monthly samples"}</h2>
      {state && <button type="button" onClick={() => setState(null)} className={btn}>Back to the monthly samples</button>}
      {error && <p role="alert" className={errorCls}>{error}</p>}
      {!list ? !error && <p className="text-sm text-ink-muted">Loading…</p> : !list.total ? (
        <p className="text-sm text-ink-muted">No sample yet. The first one is drawn with the next daily coverage count (03:30 IST).</p>
      ) : (
        <>
          <p role="status" className="text-sm text-ink tabular-nums">
            {list.offset + 1} to {list.offset + list.data.length} of {list.total} samples, {list.open} not checked
          </p>
          <ul className="grid grid-cols-1 gap-4">{list.data.map((r) => <AuditSampleItem key={r.id} row={r} onSave={onSave} />)}</ul>
          {list.total > PAGE && (
            <div className="flex gap-2 text-sm">
              <button type="button" disabled={!list.offset} onClick={() => go(Math.max(0, list.offset - PAGE))} className={btn}>Previous</button>
              <button type="button" disabled={list.offset + PAGE >= list.total} onClick={() => go(list.offset + PAGE)} className={btn}>Next</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
