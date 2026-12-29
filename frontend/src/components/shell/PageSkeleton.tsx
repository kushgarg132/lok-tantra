import { Skeleton } from "@/components/ui/Skeleton";
import { t } from "@/lib/i18n";

/** What a hub page shows until its data arrives: the `loading.tsx` of every hub route. */
export function PageSkeleton() {
  return (
    <div role="status" className="mx-auto max-w-[1440px] px-4 py-10 sm:px-6">
      <span className="sr-only">{t("shell.loading")}</span>
      <Skeleton width="min(24rem, 80%)" height="2.25rem" />
      <Skeleton lines={2} className="mt-4 max-w-2xl" />
      <div className="mt-10 grid gap-4 md:grid-cols-3">
        <Skeleton height="12rem" />
        <Skeleton height="12rem" />
        <Skeleton height="12rem" />
      </div>
    </div>
  );
}
