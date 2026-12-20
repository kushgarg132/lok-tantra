import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";

export default function ReportNotFound() {
  return (
    <div className="mx-auto max-w-3xl px-4 font-body py-12">
      <h1 className="m-0 font-display text-3xl font-semibold">{t("report.status.notFound")}</h1>
      <Button href="/" className="mt-4">{t("home.backToAsk")}</Button>
    </div>
  );
}
