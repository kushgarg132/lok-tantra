import { prisma } from "@/lib/db";
import type { AnswerCard } from "@/types/answer-card";
import { answerSlug } from "./key";

export async function findByKey(key: string): Promise<AnswerCard | null> {
  const row = await prisma.answerCard.findUnique({ where: { key } });
  return row ? (row.card as unknown as AnswerCard) : null;
}

export async function findBySlug(slug: string): Promise<AnswerCard | null> {
  const row = await prisma.answerCard.findUnique({ where: { slug } });
  return row ? (row.card as unknown as AnswerCard) : null;
}

/** First writer wins: a concurrent save with the same key returns the stored card. */
export async function saveCard(key: string, card: AnswerCard): Promise<AnswerCard> {
  const row = await prisma.answerCard.upsert({
    where: { key },
    update: {},
    create: { key, slug: answerSlug(card.question, key), question: card.question, asOf: card.provenance.asOf, card: card as object },
  });
  return row.card as unknown as AnswerCard;
}
