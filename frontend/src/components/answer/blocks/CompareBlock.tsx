import type { AnswerBlock } from "@/types/answer-card";
import { compareWidths } from "../answer-model";

export function CompareBlock({ block }: { block: Extract<AnswerBlock, { type: "compare" }> }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0 font-body text-sm text-ink">
      {compareWidths(block.items).map((i) => (
        <li key={i.label}>
          <div className="flex justify-between gap-2"><span>{i.label}</span><span>{i.value} {block.unit}</span></div>
          <div aria-hidden className="mt-1 h-2 bg-chip"><div className="h-full bg-ink-muted" style={{ width: `${i.pct}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}
