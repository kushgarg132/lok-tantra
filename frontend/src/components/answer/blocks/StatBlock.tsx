import type { AnswerBlock } from "@/types/answer-card";

export function StatBlock({ block }: { block: Extract<AnswerBlock, { type: "stat" }> }) {
  return (
    <div className="font-body">
      <p className="m-0 font-display text-5xl leading-none text-ink">
        {block.value}
        <span className="ml-2 text-lg text-ink-muted">{block.unit}</span>
      </p>
      <p className="m-0 mt-2 text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">{block.label}</p>
    </div>
  );
}
