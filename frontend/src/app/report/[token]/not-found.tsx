import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";

export default function ReportNotFound() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-12 font-body text-ink md:py-20">
      <h1 className="m-0 max-w-[24ch] text-balance font-display text-[34px] font-medium leading-[1.1] tracking-[-0.02em] md:text-5xl">{t("report.status.notFound")}</h1>
      <Button href="/" className="mt-6">{t("home.backToAsk")}</Button>
    </div>
  );
}
