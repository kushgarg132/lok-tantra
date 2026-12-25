import { Prisma } from "@prisma/client";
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

/** Structured cards (Story 12.2) are rebuilt from the DB on every ask: the newest build replaces the stored one. */
export async function replaceCard(key: string, card: AnswerCard): Promise<AnswerCard> {
  const data = { slug: card.slug, question: card.question, asOf: card.provenance.asOf, card: card as object };
  await prisma.answerCard.upsert({ where: { key }, create: { key, ...data }, update: data });
  return card;
}

/** First writer wins: a concurrent save with the same key returns the stored card. */
export async function saveCard(key: string, card: AnswerCard): Promise<AnswerCard> {
  try {
    const row = await prisma.answerCard.create({
      data: { key, slug: card.slug || answerSlug(card.question, key), question: card.question, asOf: card.provenance.asOf, card: card as object },
    });
    return row.card as unknown as AnswerCard;
  } catch (e) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== "P2002") throw e;
    const row = await prisma.answerCard.findUnique({ where: { key } });
    if (row) return row.card as unknown as AnswerCard;
    throw e; // conflict was on slug (48-bit suffix makes that negligible)
  }
}
