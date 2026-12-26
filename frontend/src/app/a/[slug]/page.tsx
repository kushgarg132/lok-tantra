import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { AnswerCard } from "@/types/answer-card";
import { ApiError, apiGet, FACT_REVALIDATE } from "@/lib/api/server";
import { t } from "@/lib/i18n";
import { SharedAnswer } from "@/components/answer/SharedAnswer";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

/** null only for a real 404; any other failure throws to the error boundary. */
async function loadCard(slug: string): Promise<AnswerCard | null> {
  try {
    return await apiGet<AnswerCard>(`/api/answers/${encodeURIComponent(slug)}`, { revalidate: FACT_REVALIDATE });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  try {
    const card = await loadCard((await params).slug);
    return card ? { title: card.question, description: card.shortAnswer } : {};
  } catch {
    return { title: t("brand.name") };
  }
}

export default async function AnswerPage({ params }: Params) {
  const card = await loadCard((await params).slug);
  if (!card) notFound();
  return <SharedAnswer card={card} />;
}
