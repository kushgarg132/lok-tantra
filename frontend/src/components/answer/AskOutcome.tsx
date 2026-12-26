import Link from "next/link";
import type { ReactNode } from "react";
import { copy } from "@shared/copy";
import type { AskResult } from "@/types/answer-card";
import { t, type MessageKey } from "@/lib/i18n";
import { focusRing, labelCaps, motionColors } from "@/components/ui/focus";

type Outcome = Exclude<AskResult, { status: "answered" }>;
const chip = `min-h-11 cursor-pointer rounded-chip border border-line bg-surface px-3 text-left text-sm text-ink hover:bg-chip ${motionColors} ${focusRing}`;

function Frame({ question, title, children }: { question: string; title: string; children: ReactNode }) {
  return (
    <section className="border border-line bg-surface p-4 font-body text-ink">
      <p className="m-0 text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">{question}</p>
      <h2 className="m-0 mt-2 font-display text-2xl leading-tight">{title}</h2>
      {children}
    </section>
  );
}

const hint = "m-0 mt-2 text-sm text-ink-muted";

/** Every Ask result that is not an Answer Card (Story 12.6): no answer, a choice, a decline, declared cases. */
export function AskOutcome({ result: r, onAsk }: { result: Outcome; onAsk: (question: string, pick?: string) => void }) {
  switch (r.status) {
    case "no_sourced_answer":
      return (
        <Frame question={r.question} title={copy.noSourcedAnswer}>
          <p className={hint}>
            {r.missing?.office ? t("ask.missingOffice", { office: r.missing.office })
              : r.missing?.layer ? t("ask.missingLayer", { layer: t(`coverage.layer.${r.missing.layer}` as MessageKey) })
              : t("ask.noSourcedAnswerHint")}
          </p>
          {r.nearest.length > 0 && (
            <ul className="m-0 mt-3 list-none p-0 text-sm">
              {r.nearest.map((n) => (
                <li key={n.href}><a href={n.href} className="text-accent underline">{n.label}</a> <span className="text-ink-muted">{n.ref}</span></li>
              ))}
            </ul>
          )}
        </Frame>
      );
    case "choices":
      return (
        <Frame question={r.question} title={t("ask.choicesTitle")}>
          <div className="mt-3 flex flex-wrap gap-2">
            {r.options.map((o) => (
              <button key={o.pick ?? o.label} type="button" onClick={() => onAsk(o.question, o.pick)} className={chip}>
                {o.label}{o.detail && <span className="block text-xs text-ink-muted">{o.detail}</span>}
              </button>
            ))}
          </div>
        </Frame>
      );
    case "declined":
      return (
        <Frame question={r.question} title={t(`ask.declined.${r.reason}`)}>
          <p className={hint}>{t("ask.declined.hint")}</p>
          <p className={`m-0 mb-2 mt-4 text-ink-muted ${labelCaps}`}>{t("ask.related")}</p>
          <div className="flex flex-wrap gap-2">
            {r.related.map((q) => <button key={q} type="button" onClick={() => onAsk(q)} className={chip}>{q}</button>)}
          </div>
        </Frame>
      );
    case "declared_cases": {
      const c = r.cases;
      return (
        <Frame question={r.question} title={r.person.name}>
          <p className="m-0 mt-2 text-base">
            {!c ? t("ask.cases.none", { na: copy.notAvailable })
              : t(c.count === 0 ? "ask.cases.zero" : c.count === 1 ? "ask.cases.one" : "ask.cases.many", { count: c.count, year: c.year })}
          </p>
          <p className={hint}>{t("ask.cases.note")}</p>
          <p className="m-0 mt-3 flex flex-wrap gap-4 text-sm">
            {c && <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer" className={`text-accent underline ${focusRing}`}>{t("ask.cases.source")}</a>}
            <Link href={`/p/${r.person.slug}`} className={`text-accent underline ${focusRing}`}>{r.person.name}</Link>
          </p>
        </Frame>
      );
    }
  }
}
