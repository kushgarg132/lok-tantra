import { t } from "@/lib/i18n";
import { Skeleton } from "@/components/ui/Skeleton";
import { labelCaps } from "@/components/ui/focus";

export function AnswerCardSkeleton({ question }: { question: string }) {
  return (
    <article aria-busy="true" aria-label={t("ask.loading")} className="border border-line bg-surface p-4 font-body text-ink">
      <p className={`m-0 text-ink-muted ${labelCaps}`}>{question}</p>
      <Skeleton className="mt-3" height="1.75rem" lines={2} />
      <Skeleton className="mt-4" height="6rem" />
      <p className="sr-only" role="status">{t("ask.loading")}</p>
    </article>
  );
}
