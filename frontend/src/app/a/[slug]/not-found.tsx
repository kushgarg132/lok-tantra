import { page, title } from "@/components/ui/page";
import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";

export default function AnswerNotFound() {
  return (
    <div className={page}>
      <h1 className={title}>{t("error.notFound")}</h1>
      <Button href="/" className="mt-6">{t("home.backToAsk")}</Button>
    </div>
  );
}
