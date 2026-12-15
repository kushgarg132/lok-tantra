import type { AnswerBlock } from "@/types/answer-card";

type Relation = Extract<AnswerBlock, { type: "relation" }>;

/** Nodes on an ellipse (percent coordinates), so the SVG edges and the positioned nodes share one space. */
function layout(n: number, i: number) {
  if (n === 1) return { x: 50, y: 50 };
  const a = (2 * Math.PI * i) / n - Math.PI / 2 + (n === 2 ? Math.PI / 2 : 0);
  return { x: 50 + 34 * Math.cos(a), y: 50 + 30 * Math.sin(a) };
}

export function RelationBlock({ block }: { block: Relation }) {
  const pos = new Map(block.nodes.map((n, i) => [n.id, layout(block.nodes.length, i)]));
  const label = (id: string) => block.nodes.find((n) => n.id === id)?.label ?? id;
  return (
    <div>
      <div className={`relative w-full max-w-[560px] ${block.nodes.length > 3 ? "h-[220px]" : "h-[180px]"}`}>
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full">
          {block.edges.map((e, i) => {
            const a = pos.get(e.from), b = pos.get(e.to);
            return a && b ? <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--color-line)" strokeWidth="1" vectorEffect="non-scaling-stroke" /> : null;
          })}
        </svg>
        {block.nodes.map((n) => {
          const p = pos.get(n.id)!;
          return (
            <div
              key={n.id}
              aria-hidden
              data-kind={n.kind}
              style={{ left: `${p.x}%`, top: `${p.y}%` }}
              className={`absolute flex min-h-16 w-max min-w-16 max-w-32 -translate-x-1/2 -translate-y-1/2 items-center justify-center border border-line bg-surface px-2 py-1 text-center font-body text-xs leading-tight text-ink ${n.kind === "person" ? "rounded-full" : "rounded-card"}`}
            >
              <span className="line-clamp-2">{n.label}</span>
            </div>
          );
        })}
        {block.edges.map((e, i) => {
          const a = pos.get(e.from), b = pos.get(e.to);
          return a && b ? (
            <span key={i} aria-hidden style={{ left: `${(a.x + b.x) / 2}%`, top: `${(a.y + b.y) / 2}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 bg-surface px-1 font-body text-xs text-ink-muted">{e.label}</span>
          ) : null;
        })}
      </div>
      <ul className="sr-only mt-2 list-none p-0 font-body text-sm text-ink-muted">
        {block.edges.map((e, i) => (
          <li key={i}>{label(e.from)} {e.label} {label(e.to)}{e.citationRef ? ` [${e.citationRef}]` : ""}</li>
        ))}
      </ul>
    </div>
  );
}
