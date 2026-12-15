import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { AnswerCard } from "@/types/answer-card";
import { apiGetOr } from "@/lib/api/server";
import { SharedAnswer } from "@/components/answer/SharedAnswer";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

export const loadCard = (slug: string) =>
  apiGetOr<AnswerCard | null>(`/api/answers/${encodeURIComponent(slug)}`, null, { revalidate: 3600 });

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const card = await loadCard((await params).slug);
  return card ? { title: card.question, description: card.shortAnswer } : {};
}

export default async function AnswerPage({ params }: Params) {
  const card = await loadCard((await params).slug);
  if (!card) notFound();
  return <SharedAnswer card={card} />;
}
