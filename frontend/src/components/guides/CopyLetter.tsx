"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { t } from "@/lib/i18n";

export function CopyLetter({ text }: { text: string }) {
  const [state, setState] = useState<"copy" | "copied" | "copyFailed">("copy");
  async function copy() {
    const done = await navigator.clipboard.writeText(text).then(() => "copied" as const, () => "copyFailed" as const);
    setState(done);
    setTimeout(() => setState("copy"), 3000);
  }
  return <Button variant="secondary" onClick={copy}><span aria-live="polite">{t(`guides.${state}`)}</span></Button>;
}
