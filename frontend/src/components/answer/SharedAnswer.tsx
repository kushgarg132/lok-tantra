"use client";

import { useRouter } from "next/navigation";
import type { AnswerCard } from "@/types/answer-card";
import { ShareableCard } from "./ShareableCard";

export function SharedAnswer({ card }: { card: AnswerCard }) {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-3xl px-4 font-body py-8 md:py-12">
      <ShareableCard card={card} onFollowUp={(q) => router.push(`/?q=${encodeURIComponent(q)}`)} />
    </div>
  );
}
