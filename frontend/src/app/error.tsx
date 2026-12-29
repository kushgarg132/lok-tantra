"use client";

import { Button } from "@/components/ui/Button";
import { page, title } from "@/components/ui/page";
import { t } from "@/lib/i18n";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className={page}>
      <h1 className={title}>{t("error.generic")}</h1>
      <div className="mt-6 flex flex-wrap gap-2">
        <Button onClick={reset}>{t("error.retry")}</Button>
        <Button href="/" variant="secondary">{t("home.backToAsk")}</Button>
      </div>
    </div>
  );
}
