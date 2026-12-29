import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { StoredPhoto } from "@/lib/data/photo";
import { loadSuppressions } from "@/lib/data/suppression";
import { createLogger } from "@/lib/observability/logger";
import { clock, httpGet } from "@/lib/updater/fetch";
import { commonsFilePage } from "./commons";
import { generateVariant } from "./processor";
import { uploadObject } from "./storage";
import { UNCLEAR_PHOTOS } from "./unclear-photos";
import { validateImageBuffer } from "./validator";

// People's photos on our own server (redesign phase 4a). Wikimedia refuses pages that link to many of its images, and a
// photo may only be shown with its author and licence, so each file page is read once and two small copies are kept.

const log = createLogger("PHOTOS");
export const PHOTO_DIR = "person-photos";
/** `<person id>-<size>-<first 8 of the checksum>.webp` */
export const PHOTO_NAME = /^([\w-]{1,64})-(128|400)-[0-9a-f]{8}\.webp$/;

export const licenceOk = (short: string) => /^(CC0\b|Public domain$|CC BY(-SA)? \d|GODL-India$)/i.test(short);

const decode = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const text = (html: string) => decode(html.replace(/<(style|script)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

export interface FilePage { licence: string; author: string | null; source: string; /** The source row as HTML, with its links. */ from: string; image: string | null }

/** Licence, author, source and preview picture of a Commons file page. */
export function readFilePage(html: string): FilePage {
  const h = html.replace(/&#95;/g, "_");
  const cell = (id: string) => new RegExp(`id="fileinfotpl_${id}"[\\s\\S]*?</td>\\s*<td[^>]*>([\\s\\S]*?)</td>`).exec(h)?.[1] ?? "";
  const aut = cell("aut"), english = /<div class="description en"[^>]*>([\s\S]*?)<\/div>/.exec(aut)?.[1];
  // A creator box holds a life story; the name is in its `fn` span.
  const creators = Array.from(aut.matchAll(/<span class="fn" id="creator">([\s\S]*?)<\/span>\s*(?:&#160;|<|$)/g), (m) => text(m[1])).filter(Boolean).join(", ");
  const author = (creators || text(english ?? aut)).replace(/^(English\s*:|Institution:|Creator:)\s*/, "").slice(0, 200);
  const from = /id="fileinfotpl_src"([\s\S]*?)(?:id="fileinfotpl_aut"|$)/.exec(h)?.[1] ?? "";
  const img = /class="fullImageLink"[\s\S]*?<img[^>]* src="(https:\/\/(?:upload|thumb)\.wikimedia\.org\/[^"?]+)/.exec(h)?.[1];
  return {
    licence: text(/class="licensetpl_short"[^>]*>([^<]*)/.exec(h)?.[1] ?? ""), author: !author || /unknown/i.test(author) ? null : author,
    source: text(cell("src")), from, image: img ? decode(img) : null,
  };
}

/** Parliament's own photos may not be reused, whatever licence an uploader put on them. */
const parliaments = (p: FilePage, page: string) => /sansad|(lok|rajya)[^a-z]?sabha|lssapi|parliamentofindia|indian-parliament|164\.100\.(24|47)\./i.test(`${p.from} ${p.author ?? ""}`)
  || /(lok|rajya)[ _]sabha[ _](photo|portrait)/i.test(decodeURIComponent(page));

const refusal = (p: FilePage, page: string) =>
  !licenceOk(p.licence) ? `licence "${p.licence}"` : !p.author ? "no author" : parliaments(p, page) ? "Parliament's photo" : UNCLEAR_PHOTOS.has(decodeURIComponent(page.split("/wiki/File:")[1])) ? "the person is not clearly shown" : !p.image ? "no picture" : null;

export type StoreResult = "stored" | "refused" | "skipped";

/** Reads the person's Commons file page and keeps two copies. A refused file is remembered, so it is asked for once. */
export async function storePersonPhoto(personId: string): Promise<StoreResult> {
  const [person, s] = await Promise.all([prisma.person.findUnique({ where: { id: personId }, select: { photoUrl: true } }), loadSuppressions(["Person"])]);
  if (!person?.photoUrl || s.has("Person", personId, "photoUrl")) return "skipped";
  const page = commonsFilePage(person.photoUrl);
  if (!page.startsWith("https://commons.wikimedia.org/wiki/File:")) return "skipped";
  const key = { entityType: "person", entityId: personId, mediaType: "profile" };
  const old = await prisma.mediaAsset.findUnique({ where: { entityType_entityId_mediaType: key }, select: { sourceUrl: true } });
  if (old?.sourceUrl === page) return "skipped";

  const file = readFilePage((await httpGet(page.replace(/%20/g, "_"), "text/html")).body);
  const save = async (data: { storageKey: string; isActive: boolean; variants: Prisma.InputJsonValue; checksum: string | null }) => {
    const row = { ...data, sourceUrl: page, sourceDomain: "commons.wikimedia.org", format: "webp", fetchedAt: new Date() };
    await prisma.mediaAsset.upsert({ where: { entityType_entityId_mediaType: key }, create: { ...key, ...row }, update: row });
  };
  const refuse = async (reason: string): Promise<StoreResult> => {
    log.info("photo refused", { personId, page, reason });
    await save({ storageKey: "", isActive: false, variants: { refused: reason }, checksum: null });
    return "refused";
  };
  const why = refusal(file, page);
  if (why) return refuse(why);
  const bytes = Buffer.from((await httpGet(file.image!, "image/*", true)).bytes ?? []);
  const checked = await validateImageBuffer(bytes);
  if (!checked.valid) return refuse(checked.reason ?? "not a picture");

  const [small, large] = [await generateVariant(bytes, "avatar"), await generateVariant(bytes, "card")];
  const put = async (size: number, v: { buffer: Buffer; checksum: string }) => {
    const name = `${personId}-${size}-${v.checksum.slice(0, 8)}.webp`;
    await uploadObject(`${PHOTO_DIR}/${name}`, v.buffer);
    return `/api/media/photo/${name}`;
  };
  const variants: StoredPhoto & { source: string } = { avatar: await put(128, small), card: await put(400, large), licence: file.licence, author: file.author!, source: file.source.slice(0, 500) };
  await save({ storageKey: `${PHOTO_DIR}/${personId}`, isActive: true, variants, checksum: large.checksum });
  return "stored";
}

const MAX_REFUSALS = 3;
const MAX_WAIT_S = 120;
const MAX_FAILURES = 5;

/** Every person whose photo is not stored yet. A 429 is waited out as asked; three in a row, a wait
 * over two minutes, or five other failures in a row end the run until tomorrow. */
export async function storePhotos(): Promise<Record<StoreResult | "failed", number>> {
  const out = { stored: 0, refused: 0, skipped: 0, failed: 0 };
  const people = await prisma.person.findMany({ where: { photoUrl: { not: null } }, select: { id: true } });
  let limited = 0, failures = 0;
  for (let i = 0; i < people.length; i++) {
    try {
      out[await storePersonPhoto(people[i].id)]++;
      limited = failures = 0;
    } catch (e) {
      const { httpStatus, retryAfterSec } = e as { httpStatus?: number; retryAfterSec?: number };
      if (httpStatus !== 429) {
        out.failed++;
        log.warn("photo not stored", { personId: people[i].id, error: (e as Error).message });
        if (++failures >= MAX_FAILURES) { log.warn("too many failures in a row: stopped until the next run", out); return out; }
        continue;
      }
      if (++limited >= MAX_REFUSALS || (retryAfterSec ?? 0) > MAX_WAIT_S) { log.warn("Wikimedia asked us to slow down: stopped until the next run", out); return out; }
      await clock.sleep((retryAfterSec ?? 30) * 1000);
      i--; // the same person again
    }
  }
  log.info("photos stored", out);
  return out;
}
