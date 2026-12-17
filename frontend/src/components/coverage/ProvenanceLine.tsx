import { copy } from "@shared/copy";
import type { Provenance } from "@/types/provenance";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { formatDate, safeHref } from "./format";

/** Where a Fact came from and when we checked it (UX-DR26). Always visible, never behind a tap. */
export function ProvenanceLine({ provenance, className }: { provenance: Provenance | null; className?: string }) {
  const cls = cn("m-0 text-sm text-ink-muted", className);
  if (!provenance) return <p className={cls}>{t("provenance.source")}: {copy.notAvailable}</p>;
  const { source, sourceUpdated, lastChecked } = provenance;
  return (
    <p className={cls}>
      {t("provenance.source")}: <a href={safeHref(source.url)} className={`text-ink-muted underline ${focusRing}`}>{source.publisher}</a> ({source.licence})
      {" · "}{t("provenance.sourceUpdated")}: {sourceUpdated ? formatDate(sourceUpdated) : copy.notAvailable}
      {" · "}{t("provenance.weChecked")}: {formatDate(lastChecked)}
    </p>
  );
}
