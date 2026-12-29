import { page, title } from "@/components/ui/page";
import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";

/** Any address the site has no page for. */
export default function NotFound() {
  return (
    <div className={page}>
      <h1 className={title}>{t("error.noPage")}</h1>
      <p className="m-0 mt-4 max-w-[60ch] text-lg">{t("error.noPageHelp")}</p>
      <Button href="/" className="mt-6">{t("home.backToAsk")}</Button>
    </div>
  );
}
