import type { AnswerBlock } from "@/types/answer-card";

export function TimelineBlock({ block }: { block: Extract<AnswerBlock, { type: "timeline" }> }) {
  return (
    <ol className="m-0 list-none border-l border-line p-0 pl-4 font-body">
      {block.events.map((e, i) => (
        <li key={i} className="relative pb-3 last:pb-0">
          <span aria-hidden className="absolute -left-[21px] top-1.5 size-2 rounded-full border border-line bg-surface" />
          <span className="block text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">{e.approximate ? "c. " : ""}{e.date}</span>
          <span className="text-sm text-ink">{e.label}</span>
        </li>
      ))}
    </ol>
  );
}
