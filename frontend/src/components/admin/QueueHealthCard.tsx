"use client";

import { Stats } from "./Stats";
import { btn, danger, panel } from "./ui";

interface Props {
  name:    string;
  counts:  { waiting?: number; active?: number; completed?: number; failed?: number; delayed?: number };
  onRequeue: () => void;
  onDrain:   () => void;
  loading:   boolean;
}

export default function QueueHealthCard({ name, counts, onRequeue, onDrain, loading }: Props) {
  const failed = counts.failed ?? 0, waiting = counts.waiting ?? 0;
  return (
    <div className={`${panel} flex flex-col gap-4`}>
      <h3 className="m-0 text-base font-semibold">{name}</h3>
      <Stats items={[
        { label: "Waiting", value: waiting }, { label: "Active", value: counts.active ?? 0 }, { label: "Done", value: counts.completed ?? 0 },
        { label: "Failed", value: failed, warn: failed > 0 }, ...(counts.delayed ? [{ label: "Delayed", value: counts.delayed }] : []),
      ]} />
      <div className="mt-auto flex flex-wrap gap-2">
        <button type="button" onClick={onRequeue} disabled={loading || !failed} className={btn}>Requeue failed<span className="sr-only"> of {name}</span></button>
        <button type="button" disabled={loading || !waiting} className={danger}
          onClick={() => { if (window.confirm(`Delete the ${waiting} waiting job(s) of ${name}? They do not run and cannot be brought back.`)) onDrain(); }}>Drain waiting<span className="sr-only"> of {name}</span></button>
      </div>
    </div>
  );
}
