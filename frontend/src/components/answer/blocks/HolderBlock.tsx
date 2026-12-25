import Link from "next/link";
import { copy } from "@shared/copy";
import type { HolderBlock as Block } from "@/types/answer-card";
import { StaleFlag } from "@/components/coverage/badges";
import { formatDate } from "@/components/coverage/format";
import { Chip } from "@/components/ui/Chip";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";

/** Who holds an Office (Story 12.2). The Source and check dates are on the card itself (`card.sources`). */
export function HolderBlock({ block }: { block: Block }) {
  return (
    <div className="border-l-2 border-accent pl-4 font-body text-ink">
      <p className="m-0 flex flex-wrap items-center gap-2 text-sm text-ink-muted">{block.office.title}{block.beta && <Chip>{copy.beta}</Chip>}</p>
      {block.holders.map((h) => (
        <div key={h.slug} className="mt-1">
          <p className="m-0 flex flex-wrap items-center gap-2 font-display text-lg">
            <Link href={`/p/${h.slug}`} className={`underline ${focusRing}`}>{h.name}</Link><StaleFlag stale={h.stale} />
          </p>
          <p className="m-0 text-sm">{t("card.tookOffice", { date: formatDate(h.since) })}{h.sinceApproximate ? ` (${copy.approximate})` : ""}</p>
        </div>
      ))}
      {block.vacant && (
        <p className="m-0 mt-1 flex flex-wrap items-center gap-2 text-sm">
          {t("office.vacantSince", { date: formatDate(block.vacant.since) })}<StaleFlag stale={block.vacant.stale} />
        </p>
      )}
    </div>
  );
}
