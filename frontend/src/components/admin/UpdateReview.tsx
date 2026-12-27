"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, ApiError } from "@/lib/api/client";
import type {
  AppliedBatch, AppliedBatchListResponse, BatchUndoResult, HeldRun, HeldRunListResponse, ProposalListResponse, ReportCounts, ReviewError, ReviewGroup, ReviewProposal,
} from "@/types/updater";

// Review Queue (Story 5.3): held source changes, approve / edit / reject / match, held runs, undo of applied changes.

const PAGE = 50;
/** Held runs shown at once; the rest wait until these are handled (a count is shown). */
const RUNS = 20;
const BATCHES = 100;
const ENTITY_TYPES = ["person", "tenure", "vacancy", "portfolio", "district", "district_constituency", "constituency"];
/** Identity and input keys: the API refuses edits to them. */
const LOCKED = new Set(["personQid", "personId", "positionId", "statementId", "label", "invalid", "electionId", "jurisdictionId"]);

const CHECK_LABELS: Record<string, string> = {
  no_start: "No start date", start_future: "Start in the future", close_without_end: "Close without end date",
  end_invalid: "Invalid end date", end_before_start: "Ends before it starts", overlap: "Office already has an open holder",
  later_holder: "A later holder of this Office is known (add the end date, or reject)",
  person_pending: "Person not yet approved", term_not_listed: "Not listed as a member of this Lok Sabha", two_seats: "Elected from two seats of this House", former_member_waiting: "A former member with a close name waits for review", former_state: "State has been divided or renamed: check it", tenure_pending: "Minister not yet matched to an approved person", start_before_tenure: "Portfolio starts before the minister's term", exists: "Person already exists", possible_duplicate: "Same name as an existing person",
  unmatched: "No matching person", no_hint: "No source id for person", name_empty: "Empty name", dob_invalid: "Invalid date of birth",
  assets_invalid: "Assets data invalid", cases_invalid: "Criminal cases data invalid", cases_mismatch: "Case list does not match the declared count", filing_url_invalid: "Affidavit link invalid", liabilities_invalid: "Liabilities data invalid", education_invalid: "Education text invalid", after_invalid: "Unreadable source record",
  op_not_allowed: "Operation not allowed", apply_failed: "Could not apply (reason in the note)",
  candidate_invalid: "Result does not fit the kind of row (NOTA, withdrawn, rejected)", votes_invalid: "Votes invalid", share_invalid: "Vote share is not 0 to 100",
  ai_review: "AI output: check it against the source",
  district_change: "District added, closed or moved: set the date of the official order, then approve",
  bench_below_five: "Bench under 5 judges", date_future: "Decision date in the future", year_mismatch: "Year differs from the decision date",
};
/** A candidate pick of a person create: nothing was created, so there is nothing to undo. */
const MATCHED_NOTE = "matched to existing person";

type View = "review" | "applied";
type Edits = Record<string, string | boolean | number | null>;

const show = (v: unknown) => (v === undefined ? "" : v === null ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));
const errorText = (e: unknown) => {
  if (e instanceof ApiError) {
    const b = e.body as ReviewError | null;
    return b?.reason ? `${b.error}: ${b.reason}` : b?.error ?? e.message;
  }
  return e instanceof Error ? e.message : "Request failed";
};
const post = <T,>(path: string, body: unknown = {}) =>
  apiFetch<T>(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

function Diff({ before, after }: { before: Record<string, unknown> | null; after: Record<string, unknown> }) {
  const keys = Array.from(new Set([...Object.keys(before ?? {}), ...Object.keys(after)]));
  return (
    <table className="w-full text-xs">
      <thead className="text-slate-500">
        <tr><th className="text-left font-normal py-1 pr-3">Field</th><th className="text-left font-normal py-1 pr-3">Before</th><th className="text-left font-normal py-1">After</th></tr>
      </thead>
      <tbody>
        {keys.map((k) => {
          const changed = k in after && show(before?.[k]) !== show(after[k]);
          return (
            <tr key={k} className={changed ? "bg-amber-950/30" : ""}>
              <td className="py-1 pr-3 font-mono text-slate-400">{k}</td>
              <td className="py-1 pr-3 text-slate-500 break-all">{before ? show(before[k]) : ""}</td>
              <td className={`py-1 break-all ${changed ? "text-amber-200" : "text-slate-400"}`}>{show(after[k])}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function ProposalCard({ p, view, onDone }: { p: ReviewProposal; view: View; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  const [edits, setEdits] = useState<Edits>({});
  // Same rule as the API: text, number, boolean or empty values only (objects are not editable here).
  const editable = Object.entries(p.after).filter(([k, v]) => !LOCKED.has(k) && (v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean"));
  // Story 5.11: a bench size or decision date the model read from the judgment.
  const aiJudgment = p.aiGenerated && !!p.aiInput?.some((r) => r.kind === "judgment" && r.done && !r.gaveUp);
  const matched = p.op === "create" && !!p.reviewNote?.startsWith(MATCHED_NOTE);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setError(null);
    // Refetch after a failure too: a 409 means someone else handled the item.
    try { await fn(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); onDone(); }
  }
  const base = `/api/admin/updates/${encodeURIComponent(p.id)}`;
  // afterHash: the API answers 409 when `after` changed since this was shown (a late AI fill).
  const approve = (allowPending = false) => run(() => post(`${base}/approve`, {
    ...(editing && Object.keys(edits).length ? { after: edits } : {}), ...(note ? { note } : {}), afterHash: p.afterHash, ...(allowPending ? { allowPending } : {}),
  }));
  const reject = () => run(() => post(`${base}/reject`, note ? { note } : {}));
  const pick = (personId: string) => run(() => post(`${base}/candidate`, { personId }));
  const undo = () => {
    if (window.confirm(`Undo this ${p.op} of ${p.entityType}? A created row is deleted.`)) run(() => post(`${base}/undo`));
  };

  return (
    <li className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-mono text-slate-300">{p.entityType}.{p.op}</span>
        <span className="text-slate-500">{p.source}</span>
        <span className="font-mono text-slate-600 truncate max-w-[16rem]" title={p.matchKey}>{p.matchKey}</span>
        {p.aiGenerated && <span className="px-1.5 py-0.5 rounded-sm border border-violet-700 bg-violet-950/40 text-violet-300">AI-generated</span>}
        {aiJudgment && <span className="px-1.5 py-0.5 rounded-sm border border-amber-700 bg-amber-950/40 text-amber-300">Bench or date read by AI: check the PDF</span>}
        {p.aiPending && <span className="px-1.5 py-0.5 rounded-sm border border-violet-800 bg-slate-900 text-violet-300">AI summary pending</span>}
        <span className="ml-auto text-slate-500">
          {view === "applied" && p.appliedAt ? `applied ${new Date(p.appliedAt).toLocaleString()}` : new Date(p.createdAt).toLocaleString()}
        </span>
      </div>

      {p.failedChecks.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {p.failedChecks.map((c) => (
            <span key={c} title={c} className="px-1.5 py-0.5 rounded-sm border border-amber-700 bg-amber-950/40 text-amber-300 text-xs">{CHECK_LABELS[c] ?? c}</span>
          ))}
        </div>
      )}

      <Diff before={p.before} after={editing ? { ...p.after, ...edits } : p.after} />

      {p.aiInput && p.aiInput.length > 0 && (
        <details className="text-xs text-slate-400">
          <summary className="cursor-pointer text-violet-300">What the model read</summary>
          {p.aiInput.map((r, i) => (
            <div key={i} className="mt-2 space-y-1">
              <div className="text-slate-500">{r.kind}{r.gaveUp ? " · given up after repeated bad answers" : !r.done ? " · pending" : ""}</div>
              <p className="whitespace-pre-wrap break-words text-slate-400">{r.text}{r.truncated ? " …" : ""}</p>
            </div>
          ))}
        </details>
      )}

      <div className="flex flex-wrap gap-3 text-xs">
        <a href={p.sourceUrl} target="_blank" rel="noreferrer" className="text-sky-400 hover:underline break-all">Source ↗</a>
        {p.reviewNote && <span className="text-slate-500">Note: {p.reviewNote}</span>}
        {view === "applied" && p.reviewedBy && <span className="text-slate-500">by {p.reviewedBy}</span>}
      </div>

      {view === "review" && p.candidates && p.candidates.length > 0 && (
        <div className="flex flex-wrap gap-2 items-center text-xs">
          <span className="text-slate-500">Same as an existing person?</span>
          {p.candidates.map((c) => (
            <button key={c.personId} disabled={busy} onClick={() => pick(c.personId)}
              className="px-2 py-1 rounded-sm border border-sky-800 text-sky-300 hover:bg-sky-950/50 disabled:opacity-50">
              This is {c.name} ({c.score})
            </button>
          ))}
        </div>
      )}

      {view === "review" && editing && (
        <div className="grid sm:grid-cols-2 gap-2">
          {editable.map(([k, v]) => {
            const cur = k in edits ? edits[k] : v;
            return typeof v === "boolean" ? (
              <label key={k} className="flex items-center gap-2 text-xs text-slate-400">
                <input type="checkbox" checked={cur === true} onChange={(e) => setEdits({ ...edits, [k]: e.target.checked })} /> {k}
              </label>
            ) : (
              <label key={k} className="text-xs text-slate-400 space-y-1">
                <span className="font-mono">{k}</span>
                <input value={cur === null ? "" : String(cur)} inputMode={typeof v === "number" ? "numeric" : undefined}
                  // A number field sends a number when the text is one (the API refuses anything else for it).
                  onChange={(e) => { const t = e.target.value; setEdits({ ...edits, [k]: t === "" ? null : typeof v === "number" && t.trim() !== "" && Number.isFinite(Number(t)) ? Number(t) : t }); }}
                  className="w-full bg-slate-800 border border-slate-700 text-slate-200 rounded-sm px-2 py-1" />
              </label>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap gap-2 items-center">
        {view === "review" ? (
          <>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Review note (optional)…"
              className="flex-1 min-w-[12rem] bg-slate-800 border border-slate-700 text-slate-300 text-xs rounded-sm px-2 py-1.5" />
            {editable.length > 0 && (
              <button disabled={busy} onClick={() => { setEditing(!editing); setEdits({}); }}
                className="px-3 py-1.5 text-xs rounded-sm bg-slate-700 hover:bg-slate-600 text-slate-200 disabled:opacity-50">{editing ? "Cancel edit" : "Edit"}</button>
            )}
            {p.aiPending ? (
              <button disabled={busy} onClick={() => approve(true)} className="px-3 py-1.5 text-xs rounded-sm bg-emerald-900 hover:bg-emerald-800 text-white disabled:opacity-50">
                {editing && Object.keys(edits).length ? "Save and approve without AI field" : "Approve without AI field"}
              </button>
            ) : (
              <button disabled={busy} onClick={() => approve()} className="px-3 py-1.5 text-xs rounded-sm bg-emerald-800 hover:bg-emerald-700 text-white disabled:opacity-50">
                {editing && Object.keys(edits).length ? "Save and approve" : "Approve"}
              </button>
            )}
            <button disabled={busy} onClick={reject} className="px-3 py-1.5 text-xs rounded-sm bg-red-900 hover:bg-red-800 text-red-200 disabled:opacity-50">Reject</button>
          </>
        ) : matched ? (
          <span className="text-xs text-slate-500">Matched to an existing person: nothing to undo</span>
        ) : (
          <button disabled={busy} onClick={undo} className="px-3 py-1.5 text-xs rounded-sm bg-slate-700 hover:bg-slate-600 text-slate-200 disabled:opacity-50">Undo</button>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    </li>
  );
}

const groupText = (g: Pick<ReviewGroup, "entityType" | "op" | "reviewGroup">) => `${g.entityType}.${g.op}${g.reviewGroup ? ` · ${g.reviewGroup}` : ""}`;

/** One group of a held run: draw the spot-check, approve its items one by one, then the rest together (Story 8.10). */
export function GroupRow({ runId, g, onDone }: { runId: string; g: ReviewGroup; onDone: (notice?: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const b = g.batch;
  async function run(fn: () => Promise<string | null>) {
    setBusy(true); setMessage(null);
    let notice: string | undefined;
    try { notice = (await fn()) ?? undefined; } catch (e) { setMessage(errorText(e)); } finally { setBusy(false); onDone(notice); }
  }
  const draw = () => run(async () => {
    await post(`/api/admin/updates/runs/${encodeURIComponent(runId)}/spot-check`, { entityType: g.entityType, op: g.op, reviewGroup: g.reviewGroup });
    return null;
  });
  const approveRest = () => {
    if (!window.confirm(`Apply the other ${g.open} change(s) of ${groupText(g)}?`)) return;
    run(async () => {
      const r = await post<{ applied: number; failed: number }>(`/api/admin/updates/batches/${encodeURIComponent(b!.id)}/approve`);
      return r.failed ? `${r.applied} applied. ${r.failed} could not apply and are in the review list.` : null;
    });
  };
  return (
    <li className="border-t border-orange-900/50 pt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-mono text-slate-300">{groupText(g)}</span>
        <span className="text-slate-500">{g.open} waiting</span>
        <span className="ml-auto">
          {!b ? (
            <button disabled={busy} onClick={draw} className="px-3 py-1.5 rounded-sm bg-slate-700 hover:bg-slate-600 text-slate-200 disabled:opacity-50">Start spot-check</button>
          ) : b.state === "passed" ? (
            <button disabled={busy} onClick={approveRest} className="px-3 py-1.5 rounded-sm bg-emerald-800 hover:bg-emerald-700 text-white disabled:opacity-50">Approve the other {g.open}</button>
          ) : b.state === "blocked" ? (
            <span className="text-red-300">Spot-check failed: review the rest in the list below, or reject the run</span>
          ) : (
            <span className="text-slate-400">Spot-check: {b.size - b.pending.length} of {b.size} approved</span>
          )}
        </span>
      </div>
      {b?.state === "checking" && <ul className="space-y-3">{b.pending.map((p) => <ProposalCard key={p.id} p={p} view="review" onDone={() => onDone()} />)}</ul>}
      {message && <p role="alert" className="text-xs text-red-300">{message}</p>}
    </li>
  );
}

/** A bulk approval, undone as one batch (Story 8.10). */
export function BatchRow({ b, onDone }: { b: AppliedBatch; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  async function undo() {
    if (!window.confirm(`Undo all ${b.changes} change(s) of this batch? Created rows are deleted.`)) return;
    setBusy(true); setMessage(null);
    try {
      const r = await post<BatchUndoResult>(`/api/admin/updates/batches/${encodeURIComponent(b.id)}/undo`);
      if (r.failed) setMessage(`${r.undone} undone. ${r.failed} could not be undone, e.g. ${r.reasons[0].matchKey}: ${r.reasons[0].reason}`);
    } catch (e) { setMessage(errorText(e)); } finally { setBusy(false); onDone(); }
  }
  return (
    <li className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-slate-200">Bulk approval</span>
        <span className="font-mono text-slate-300">{groupText(b)}</span>
        <span className="text-slate-500">{b.source}</span>
        <span className="text-slate-400">{b.changes} change(s)</span>
        {b.approvedAt && <span className="text-slate-500">{new Date(b.approvedAt).toLocaleString()}</span>}
        <button disabled={busy} onClick={undo} className="ml-auto px-3 py-1.5 rounded-sm bg-slate-700 hover:bg-slate-600 text-slate-200 disabled:opacity-50">Undo batch</button>
      </div>
      {message && <p role="alert" className="text-red-300">{message}</p>}
    </li>
  );
}

export function HeldRunCard({ r, onDone }: { r: HeldRun; onDone: (notice?: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const total = Object.values(r.counts).reduce((a, b) => a + b, 0);
  async function act(kind: "approve" | "reject") {
    // A run held for its row count may have no changes: the decision is then about the lower count alone (Story 8.8).
    const question = total ? `Reject all ${total} held change(s) of this run?` : `${kind === "approve" ? "Accept" : "Reject"} this run? It has no held changes.`;
    if (!window.confirm(question)) return;
    setBusy(true); setError(null);
    try { await post(`/api/admin/updates/runs/${encodeURIComponent(r.id)}/${kind}`); } catch (e) { setError(errorText(e)); } finally { setBusy(false); onDone(); }
  }
  return (
    <li className="rounded-xl border border-orange-800/60 bg-orange-950/20 p-4 space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-orange-200">Held run</span>
        <span className="text-slate-400">{r.source}</span>
        <span className="text-slate-500">{new Date(r.startedAt).toLocaleString()}</span>
        <span className="ml-auto text-slate-400">{Object.entries(r.counts).map(([op, n]) => `${n} ${op}`).join(", ")}</span>
      </div>
      <p className="text-xs text-orange-300">{r.heldReason}</p>
      <button onClick={() => setOpen(!open)} className="text-xs text-slate-400 hover:text-slate-200">
        {open ? "Hide" : "Show"} changes{total > r.proposals.length ? ` (first ${r.proposals.length} of ${total})` : ""}
      </button>
      {open && (
        <ul className="space-y-2">
          {r.proposals.map((p) => (
            <li key={p.id} className="border-t border-slate-800 pt-2">
              <div className="flex flex-wrap gap-3 text-xs mb-1">
                <span className="font-mono text-slate-400">{p.entityType}.{p.op} {p.matchKey}</span>
                <a href={p.sourceUrl} target="_blank" rel="noreferrer" className="text-sky-400 hover:underline">Source ↗</a>
              </div>
              <Diff before={p.before} after={p.after} />
            </li>
          ))}
        </ul>
      )}
      {r.groups.length > 0 && (
        <ul className="space-y-2">{r.groups.map((g) => <GroupRow key={groupText(g)} runId={r.id} g={g} onDone={onDone} />)}</ul>
      )}
      <div className="flex gap-2">
        {/* Changes are approved by group, after a spot-check; the run itself only once none is left. */}
        {total === 0 && <button disabled={busy} onClick={() => act("approve")} className="px-3 py-1.5 text-xs rounded-sm bg-emerald-800 hover:bg-emerald-700 text-white disabled:opacity-50">Accept run</button>}
        <button disabled={busy} onClick={() => act("reject")} className="px-3 py-1.5 text-xs rounded-sm bg-red-900 hover:bg-red-800 text-red-200 disabled:opacity-50">Reject all</button>
      </div>
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    </li>
  );
}

/** Open error reports by the reported Person's party (Story 13.6): a pile on one party may be a campaign. */
export function ReportCountsPanel({ c }: { c: ReportCounts }) {
  if (!c.total) return null;
  return (
    <section aria-labelledby="rc-title" className="rounded-xl border border-slate-800 p-3 text-xs">
      <h2 id="rc-title" className="text-slate-300 font-semibold mb-2">Open error reports by party ({c.total})</h2>
      <table className="text-slate-400">
        <thead className="sr-only"><tr><th scope="col">Party</th><th scope="col">Open reports</th></tr></thead>
        <tbody>
          {c.data.map((r) => (
            <tr key={r.party ?? ""}><td className="pr-4 py-0.5">{r.party ?? "No party recorded"}</td><td className="text-right text-slate-200">{r.open}</td></tr>
          ))}
          {c.notAboutPerson > 0 && <tr><td className="pr-4 py-0.5">Not about a person</td><td className="text-right text-slate-200">{c.notAboutPerson}</td></tr>}
        </tbody>
      </table>
    </section>
  );
}

export default function UpdateReview() {
  const [view, setView] = useState<View>("review");
  const [source, setSource] = useState("");
  const [entityType, setEntityType] = useState("");
  const [offset, setOffset] = useState(0);
  const [list, setList] = useState<ProposalListResponse | null>(null);
  const [runs, setRuns] = useState<HeldRun[]>([]);
  const [runsTotal, setRunsTotal] = useState(0);
  const [batches, setBatches] = useState<AppliedBatch[]>([]);
  const [batchesTotal, setBatchesTotal] = useState(0);
  const [notice, setNotice] = useState<string | null>(null); // outlives the card it came from
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reports, setReports] = useState<ReportCounts | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    const q = new URLSearchParams({ view, limit: String(PAGE), offset: String(offset) });
    if (source) q.set("source", source);
    if (entityType) q.set("entityType", entityType);
    try {
      const [l, r, b, c] = await Promise.all([
        apiFetch<ProposalListResponse>(`/api/admin/updates?${q}`),
        view === "review" ? apiFetch<HeldRunListResponse>(`/api/admin/updates/runs?limit=${RUNS}`) : Promise.resolve({ data: [] as HeldRun[], total: 0 }),
        view === "applied" ? apiFetch<AppliedBatchListResponse>(`/api/admin/updates/batches?limit=${BATCHES}`) : Promise.resolve({ data: [] as AppliedBatch[], total: 0 }),
        view === "review" ? apiFetch<ReportCounts>("/api/admin/updates/report-counts") : Promise.resolve(null),
      ]);
      // The last items of a page were handled: step back to the last page that has items.
      if (offset > 0 && l.data.length === 0 && l.total > 0) { setOffset(Math.floor((l.total - 1) / PAGE) * PAGE); return; }
      setList(l); setRuns(r.data); setRunsTotal(r.total); setBatches(b.data); setBatchesTotal(b.total); setReports(c);
    } catch (e) { setError(errorText(e)); } finally { setLoading(false); }
  }, [view, source, entityType, offset]);

  useEffect(() => { load(); }, [load]);

  const sources = Array.from(new Set(["wikidata-offices", ...(list?.sources ?? [])]));
  const total = list?.total ?? 0;
  const select = "bg-slate-800 border border-slate-700 text-slate-300 text-xs rounded-sm px-2 py-1.5";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" className="flex rounded-lg border border-slate-700 overflow-hidden text-xs">
          {(["review", "applied"] as const).map((v) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => { setView(v); setOffset(0); }}
              className={`px-3 py-1.5 ${view === v ? "bg-slate-700 text-white" : "text-slate-400 hover:bg-slate-800"}`}>
              {v === "review" ? "Review" : "Applied"}
            </button>
          ))}
        </div>
        <select aria-label="Source" value={source} onChange={(e) => { setSource(e.target.value); setOffset(0); }} className={select}>
          <option value="">All sources</option>
          {sources.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select aria-label="Entity type" value={entityType} onChange={(e) => { setEntityType(e.target.value); setOffset(0); }} className={select}>
          <option value="">All types</option>
          {ENTITY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <span className="ml-auto text-xs text-slate-500">{total} item(s)</span>
      </div>

      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}

      {notice && <p role="status" className="text-sm text-orange-300">{notice}</p>}

      {view === "review" && reports && <ReportCountsPanel c={reports} />}

      {view === "review" && runs.length > 0 && (
        <ul className="space-y-3">{runs.map((r) => <HeldRunCard key={r.id} r={r} onDone={(n) => { setNotice(n ?? null); load(); }} />)}</ul>
      )}
      {view === "applied" && batches.length > 0 && (
        <ul className="space-y-3">{batches.map((b) => <BatchRow key={b.id} b={b} onDone={load} />)}</ul>
      )}
      {view === "applied" && batchesTotal > batches.length && (
        <p className="text-xs text-slate-400">{batchesTotal - batches.length} older bulk approval(s) are not listed.</p>
      )}
      {view === "review" && runsTotal > runs.length && (
        <p className="text-xs text-orange-300">{runsTotal - runs.length} more held run(s) appear once these are handled.</p>
      )}

      {loading && !list ? (
        <div className="text-center py-12 text-slate-500 text-sm animate-pulse">Loading…</div>
      ) : (list?.data.length ?? 0) === 0 ? (
        <div className="text-center py-12 text-slate-500 text-sm rounded-xl border border-slate-800">
          {view === "review" ? "✓ Nothing waiting for review" : "No applied changes"}
        </div>
      ) : (
        <ul className={`space-y-3 ${loading ? "opacity-60" : ""}`}>
          {list!.data.map((p) => <ProposalCard key={p.id} p={p} view={view} onDone={load} />)}
        </ul>
      )}

      {total > PAGE && (
        <div className="flex items-center justify-between text-xs text-slate-400">
          <button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))} className="px-3 py-1.5 rounded-sm border border-slate-700 disabled:opacity-40">← Previous</button>
          <span>{offset + 1}–{Math.min(offset + PAGE, total)} of {total}</span>
          <button disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)} className="px-3 py-1.5 rounded-sm border border-slate-700 disabled:opacity-40">Next →</button>
        </div>
      )}
    </div>
  );
}
