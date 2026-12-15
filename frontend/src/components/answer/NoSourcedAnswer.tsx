import type { NearestLink } from "@/types/answer-card";
import { t } from "@/lib/i18n";

export function NoSourcedAnswer({ question, nearest }: { question: string; nearest: NearestLink[] }) {
  return (
    <section className="border border-line bg-surface p-4 font-body text-ink">
      <p className="m-0 text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">{question}</p>
      <h2 className="m-0 mt-2 font-display text-2xl leading-tight">{t("ask.noSourcedAnswer")}</h2>
      <p className="m-0 mt-2 text-sm text-ink-muted">{t("ask.noSourcedAnswerHint")}</p>
      {nearest.length > 0 && (
        <ul className="m-0 mt-3 list-none p-0 text-sm">
          {nearest.map((n) => (
            <li key={n.href}><a href={n.href} className="text-accent underline">{n.label}</a> <span className="text-ink-muted">{n.ref}</span></li>
          ))}
        </ul>
      )}
    </section>
  );
}
