"use client";

import { useState } from "react";
import type { AnswerCard as Card } from "@/types/answer-card";
import { t } from "@/lib/i18n";
import { AnswerCard } from "./AnswerCard";
import { shareTarget } from "./answer-model";

/** AnswerCard with the Share button wired: native share sheet when present, else copy the link. */
export function ShareableCard({ card, onFollowUp }: { card: Card; onFollowUp: (q: string) => void }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    const target = shareTarget(card, window.location.origin);
    try {
      if (navigator.share) await navigator.share(target);
      else {
        await navigator.clipboard.writeText(target.url);
        setCopied(true);
        setTimeout(() => setCopied(false), 3000);
      }
    } catch { /* share sheet dismissed */ }
  }
  return (
    <>
      <AnswerCard card={card} onFollowUp={onFollowUp} onShare={share} />
      <p role="status" className="m-0 mt-2 min-h-5 text-sm text-ink-muted">{copied ? t("share.copied") : ""}</p>
    </>
  );
}
