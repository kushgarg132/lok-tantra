"use client";

import { useEffect, useState } from "react";
import type { PositionLayer } from "@/types/provenance";
import { apiFetch } from "@/lib/api/client";
import { t, type MessageKey } from "@/lib/i18n";
import { errorText, whenText } from "./suppression-model";
import { error as errorCls } from "./ui";

// ADMIN Gap view (Story 12.6): counts by Office and Layer, and the latest questions.

type Layer = PositionLayer | null;
export interface Gaps {
  offices: { office: string; layer: Layer; count: number }[];
  layers: { layer: Layer; count: number }[];
  recent: { id: string; question: string; office: string | null; layer: Layer; createdAt: string }[];
  total: number;
}
const layerName = (l: Layer) => (l ? t(`coverage.layer.${l}` as MessageKey) : "Not known");

function Table({ title, head, rows }: { title: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <section>
      <h2 className="m-0 text-base font-semibold mb-2">{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-ink-muted">None.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-ink-muted text-sm"><tr>{head.map((h) => <th key={h} scope="col" className="text-left font-normal py-2 pr-3">{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className="py-2 pr-3 text-ink">{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function GapTables({ data }: { data: Gaps }) {
  return (
    <div className="grid grid-cols-1 gap-8">
      <Table title={`By layer (${data.total} in all)`} head={["Layer", "Questions"]} rows={data.layers.map((l) => [layerName(l.layer), l.count])} />
      <Table title="By office" head={["Office", "Layer", "Questions"]} rows={data.offices.map((o) => [o.office, layerName(o.layer), o.count])} />
      <Table title="Latest questions" head={["Question", "Office", "Layer", "When"]}
        rows={data.recent.map((r) => [r.question, r.office ?? "—", layerName(r.layer), whenText(r.createdAt)])} />
    </div>
  );
}

export function GapReport() {
  const [data, setData] = useState<Gaps | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    apiFetch<Gaps>("/api/admin/gaps?limit=100").then(setData, (e: unknown) => setError(errorText(e)));
  }, []);
  if (error) return <p role="alert" className={errorCls}>{error}</p>;
  return data ? <GapTables data={data} /> : <p className="text-sm text-ink-muted">Loading…</p>;
}
