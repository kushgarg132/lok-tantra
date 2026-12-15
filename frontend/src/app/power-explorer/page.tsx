import type { Metadata } from "next";
import { PowerExplorer } from "@/components/power-explorer/PowerExplorer";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: "Power Explorer",
  description:
    "Interactive graph of India's national power structure, centred on the Prime Minister: who holds each office, and how offices relate.",
};

// The shell renders on the server; the graph loads in the browser from /api/graph/temporal.
export default function PowerExplorerPage() {
  return (
    <div className="min-h-screen">
      <section className="border-b border-slate-200 px-4 py-6 sm:px-6 dark:border-slate-800">
        <div className="mx-auto max-w-[1440px]">
          <h1 className="font-display text-2xl font-extrabold tracking-tight md:text-3xl">Power Explorer</h1>
          <p className="mt-2 max-w-3xl font-body text-ink-muted">{t("explorer.subtitle")}</p>
        </div>
      </section>
      <PowerExplorer />
    </div>
  );
}
