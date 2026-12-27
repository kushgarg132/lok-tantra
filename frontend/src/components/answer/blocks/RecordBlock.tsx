import Link from "next/link";
import { copy } from "@shared/copy";
import type { RecordBlock as Block } from "@/types/answer-card";
import { BetaBadge, StaleFlag } from "@/components/coverage/badges";
import { formatDate } from "@/components/coverage/format";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";

/** Dated rows about a Person or a place (Story 12.3). The Sources are on the card itself (`card.sources`). */
export function RecordBlock({ block }: { block: Block }) {
  return (
    <div className="border-l-2 border-accent pl-4 font-body text-ink">
      <ul className="m-0 list-none p-0">
        {block.rows.map((r, i) => (
          <li key={i} className="mt-3 first:mt-0">
            {r.value !== null && <p className="m-0 text-sm text-ink-muted">{r.label}</p>}
            <p className="m-0 flex flex-wrap items-center gap-2 font-display text-lg">
              <Link href={r.href} className={`underline ${focusRing}`}>{r.value ?? r.label}</Link>{r.beta && <BetaBadge layer="DISTRICT" />}<StaleFlag stale={r.stale} />
            </p>
            {r.from && (
              <p className="m-0 text-sm">
                {r.to ? t("card.fromTo", { from: formatDate(r.from), to: formatDate(r.to) }) : t("card.since", { date: formatDate(r.from) })}
                {r.fromApproximate ? ` (${copy.approximate})` : ""}
              </p>
            )}
          </li>
        ))}
      </ul>
      {block.more > 0 && <p className="m-0 mt-3 text-sm"><Link href={block.href} className={`underline ${focusRing}`}>{t("card.more", { n: block.more })}</Link></p>}
    </div>
  );
}
