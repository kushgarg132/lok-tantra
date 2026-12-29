import { prisma } from "@/lib/db";
import { commonsFilePage } from "@/lib/media/commons";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import type { Photo } from "@/types/photo";
import type { PhotoCredits } from "@/types/views/photo-credits";

/** `MediaAsset.variants` of a stored person photo. */
export type StoredPhoto = { avatar: string; card: string; licence: string; author: string };

/**
 * The stored photo of each row's person. Pass rows that already went through withSuppression(): a hidden photoUrl is null
 * there, and a photo is only shown while it is the file the person's photoUrl names.
 */
export async function photosOf(rows: { id: string; photoUrl: string | null }[]): Promise<Map<string, Photo>> {
  const pages = new Map(rows.flatMap((r) => (r.photoUrl ? [[r.id, commonsFilePage(r.photoUrl)] as const] : [])));
  if (!pages.size) return new Map();
  const assets = await prisma.mediaAsset.findMany({
    where: { entityType: "person", mediaType: "profile", isActive: true, entityId: { in: Array.from(pages.keys()) } }, select: { entityId: true, sourceUrl: true, variants: true },
  });
  return new Map(assets.flatMap((a) => {
    const v = a.variants as StoredPhoto | null;
    return v?.avatar && v.card && a.sourceUrl && a.sourceUrl === pages.get(a.entityId)
      ? [[a.entityId, { small: v.avatar, large: v.card, licence: v.licence, author: v.author, page: a.sourceUrl }] as const] : [];
  }));
}

/** The photo a person has now; null when there is none or an admin has hidden it. */
export async function photoOf(id: string): Promise<Photo | null> {
  const person = withSuppression(await loadSuppressions(["Person"]), "Person", await prisma.person.findUnique({ where: { id }, select: { id: true, photoUrl: true } }));
  return person ? (await photosOf([person])).get(id) ?? null : null;
}

/** Every photo shown, with its author and licence, by name. */
export async function getPhotoCredits(limit: number, offset: number): Promise<PhotoCredits> {
  const s = await loadSuppressions(["Person"]);
  const stored = await prisma.mediaAsset.findMany({ where: { entityType: "person", mediaType: "profile", isActive: true }, select: { entityId: true } });
  const people = withSuppression(s, "Person", await prisma.person.findMany({ where: { id: { in: stored.map((a) => a.entityId) } }, select: { id: true, name: true, photoUrl: true } }));
  const photos = await photosOf(people);
  const all = people.flatMap((p) => { const x = photos.get(p.id); return x ? [{ name: p.name, author: x.author, licence: x.licence, page: x.page }] : []; })
    .sort((a, b) => a.name.localeCompare(b.name, "en") || a.page.localeCompare(b.page));
  return { items: all.slice(offset, offset + limit), total: all.length };
}
