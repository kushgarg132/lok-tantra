import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { AnswerCard } from "@/types/answer-card";
import { answerSlug } from "./key";

/** A card stored before Story 12.7 (no `builtAt`) is a miss, so the ask rebuilds it. */
export async function findByKey(key: string): Promise<AnswerCard | null> {
  const row = await prisma.answerCard.findUnique({ where: { key } });
  return row?.builtAt ? (row.card as unknown as AnswerCard) : null;
}

export type StoredCard = { key: string; question: string; asOf: string; card: AnswerCard; entityRefs: string[]; builtAt: Date | null };

export async function findBySlug(slug: string): Promise<StoredCard | null> {
  const row = await prisma.answerCard.findUnique({ where: { slug } });
  return row && { ...row, card: row.card as unknown as AnswerCard };
}

const DAY = 86_400_000;
// An event is stamped inside its transaction (up to 60 s, updater/apply), so a card read just before the commit can be
// younger than an event it did not see.
const COMMIT_MARGIN = 120_000;

/**
 * Whether a stored card must be rebuilt (Story 12.7, D25): an EntityEvent (a Suppression writes one too) on an entity
 * it refers to since it was built. Decided on read, so every event writer counts without a hook. A new term or Vacancy
 * has an id no card knows yet: its event names the Office or the Person. What changes without an event (freshness
 * flags, Source permission, seeds) is caught by the one-day limit.
 */
export async function isStale({ entityRefs, builtAt }: Pick<StoredCard, "entityRefs" | "builtAt">, now = new Date()): Promise<boolean> {
  if (!builtAt) return true;
  if (!entityRefs.length) return false; // RAG card: written from the content in the repo, no entity to change
  if (+now - +builtAt > DAY) return true;
  const event = await prisma.entityEvent.findFirst({
    where: {
      timestamp: { gt: new Date(+builtAt - COMMIT_MARGIN) },
      OR: [
        { entityId: { in: entityRefs } },
        ...entityRefs.flatMap((id) => ["before", "after"].flatMap((side) => ["positionId", "personId"].map((key) => ({ payload: { path: [side, key], equals: id } })))),
      ],
    },
    select: { id: true },
  });
  return !!event;
}

/** The newest build replaces the stored one (Story 12.2). `builtAt` is taken before the Facts are read. */
export async function replaceCard(key: string, card: AnswerCard, entityRefs: string[], builtAt: Date): Promise<AnswerCard> {
  const data = { slug: card.slug, question: card.question, asOf: card.provenance.asOf, card: card as object, entityRefs, builtAt };
  await prisma.answerCard.upsert({ where: { key }, create: { key, ...data }, update: data });
  return card;
}

/** First writer wins: a concurrent save with the same key returns the stored card. A card from before 12.7 is replaced. */
export async function saveCard(key: string, card: AnswerCard): Promise<AnswerCard> {
  const builtAt = new Date();
  const { count } = await prisma.answerCard.updateMany({ where: { key, builtAt: null }, data: { card: card as object, builtAt } });
  if (count) return card;
  try {
    const row = await prisma.answerCard.create({
      data: { key, slug: card.slug || answerSlug(card.question, key), question: card.question, asOf: card.provenance.asOf, card: card as object, builtAt },
    });
    return row.card as unknown as AnswerCard;
  } catch (e) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== "P2002") throw e;
    const row = await prisma.answerCard.findUnique({ where: { key } });
    if (row) return row.card as unknown as AnswerCard;
    throw e; // conflict was on slug (48-bit suffix makes that negligible)
  }
}
