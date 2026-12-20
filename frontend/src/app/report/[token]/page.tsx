import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { formatDate } from "@/components/coverage/format";
import { statusKey } from "@/components/coverage/report-model";
import { loadReport } from "@/lib/api/reports";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

// The token is the only key to a report: never indexed, never sent on as a Referer (next.config.mjs sets the header too).
export const metadata: Metadata = {
  title: t("report.status.title"), description: t("report.status.description"),
  robots: { index: false, follow: false }, referrer: "no-referrer",
};

/** Story 13.5 (UX-DR31): the status of one error report, by its private link. The report text is never shown. */
export default async function ReportStatusPage({ params }: { params: Promise<{ token: string }> }) {
  const report = await loadReport((await params).token);
  if (!report) notFound();
  return (
    <article className="mx-auto max-w-3xl px-4 py-8 font-body text-ink md:py-12">
      <h1 className="m-0 font-display text-3xl font-semibold md:text-4xl">{t("report.status.title")}</h1>
      <p className="m-0 mt-4 text-lg" role="status">{t(statusKey[report.status])}</p>
      <p className="m-0 mt-2 text-sm text-ink-muted">{t("report.status.filed", { date: formatDate(report.createdAt) })}</p>
      <p className="m-0 mt-6 text-sm text-ink-muted">{t("report.status.private")}</p>
    </article>
  );
}
