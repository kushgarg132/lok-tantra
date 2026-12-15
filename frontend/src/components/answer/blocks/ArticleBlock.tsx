import type { AnswerBlock } from "@/types/answer-card";
import { highlightParts } from "../answer-model";

export function ArticleBlock({ block }: { block: Extract<AnswerBlock, { type: "article" }> }) {
  return (
    <figure className="m-0 border-l-2 border-accent pl-4">
      <blockquote className="m-0 font-display text-lg leading-snug text-ink">
        {highlightParts(block.quote, block.highlight).map((p, i) =>
          p.marked ? <mark key={i} className="bg-chip px-0.5 text-ink underline decoration-accent decoration-2 underline-offset-2">{p.text}</mark> : <span key={i}>{p.text}</span>,
        )}
      </blockquote>
      <figcaption className="mt-2 font-body text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">{block.ref}</figcaption>
    </figure>
  );
}
