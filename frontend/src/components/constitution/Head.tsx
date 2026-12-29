import type { ReactNode } from "react";
import { LinkTabs } from "@/components/power/PowerTabs";
import { t } from "@/lib/i18n";

/** Title and tabs of both Constitution pages. */
export const Head = ({ current, children }: { current: "text" | "acts"; children: ReactNode }) => (
  <div className="mx-auto max-w-[1280px] px-4 py-8 font-body text-ink md:py-10">
    <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
      <h1 className="m-0 font-display text-[28px] font-medium leading-[1.15] tracking-[-0.02em] md:text-4xl">{t("constitution.title")}</h1>
      <LinkTabs label={t("constitution.tabs")} current={current} tabs={[
        { id: "text", href: "/constitution", label: t("constitution.tab.text") }, { id: "acts", href: "/constitution/acts", label: t("constitution.tab.acts") },
      ]} />
    </div>
    {children}
  </div>
);
