"use client";

import { Button } from "@/components/ui/Button";
import { t } from "@/lib/i18n";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 font-body">
      <h1 className="m-0 font-display text-3xl font-semibold">{t("error.generic")}</h1>
      <div className="mt-4 flex gap-2">
        <Button onClick={reset}>{t("error.retry")}</Button>
        <Button href="/" variant="secondary">{t("home.backToAsk")}</Button>
      </div>
    </div>
  );
}
