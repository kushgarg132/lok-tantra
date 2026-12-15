"use client";

import { useState, type FormEvent } from "react";
import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

/** Phone-only bar pinned above BottomNav; the shell opens the dialog and asks. */
export function AskBar({ onAsk }: { onAsk: (question: string) => void }) {
  const [q, setQ] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    onAsk(q);
    setQ("");
  }
  return (
    <form onSubmit={submit} className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-40 flex gap-2 border-t border-line bg-bg p-2 md:hidden">
      <div className="flex-1">
        <Input label={t("ask.placeholder")} hideLabel placeholder={t("ask.placeholder")} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Button type="submit" className="self-end">{t("ask.submit")}</Button>
    </form>
  );
}
