/** A row of counts; `warn` marks one that needs a look. */
export function Stats({ items }: { items: { label: string; value: string | number; warn?: boolean }[] }) {
  return (
    <dl className="m-0 flex flex-wrap gap-x-10 gap-y-4">
      {items.map((s) => (
        <div key={s.label} className="flex flex-col-reverse">
          <dt className="text-sm text-ink-muted">{s.label}</dt>
          <dd className={`m-0 font-display text-3xl font-medium tabular-nums tracking-[-0.02em] ${s.warn ? "text-signal" : "text-ink"}`}>{s.value}</dd>
        </div>
      ))}
    </dl>
  );
}
