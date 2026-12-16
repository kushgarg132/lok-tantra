import { createHash } from "crypto";
import { prisma } from "@/lib/db";
import type { RawDoc } from "./types";

export const hashDoc = (doc: RawDoc) => createHash("sha256").update(doc.body).digest("hex");

export type ChangedDoc = RawDoc & { prevItems: number | null };

/** Docs whose content hash differs from the stored SourceSnapshot (new docs included), with the item count stored for each. */
export async function changedDocs(source: string, docs: RawDoc[]): Promise<ChangedDoc[]> {
  if (docs.length === 0) return [];
  const snaps = await prisma.sourceSnapshot.findMany({
    where: { source, key: { in: docs.map((d) => d.key) } }, select: { key: true, contentHash: true, itemCount: true },
  });
  const known = new Map(snaps.map((s) => [s.key, s]));
  return docs.filter((d) => known.get(d.key)?.contentHash !== hashDoc(d)).map((d) => ({ ...d, prevItems: known.get(d.key)?.itemCount ?? null }));
}

/** Called only after the run's proposals are stored, so a crash re-parses next time. `items`: valid items per doc key. */
export async function saveSnapshots(source: string, docs: RawDoc[], fetchedAt: Date, items: Map<string, number> = new Map()): Promise<void> {
  await prisma.$transaction(docs.map((d) => {
    const data = { url: d.url, contentHash: hashDoc(d), itemCount: items.get(d.key) ?? null, fetchedAt };
    return prisma.sourceSnapshot.upsert({ where: { source_key: { source, key: d.key } }, create: { source, key: d.key, ...data }, update: data });
  }));
}

const MAX_BYTES = 20 * 1024 * 1024;
const USER_AGENT = "LokTantraUpdater/1.0 (+https://loktantra.161.118.167.148.nip.io)";

/** GET for adapters: 30 s timeout, 20 MB cap, throws on a non-2xx status. */
export async function httpGet(url: string, accept = "*/*"): Promise<RawDoc & { status: number }> {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: accept }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw Object.assign(new Error(`GET ${url} failed: HTTP ${res.status}`), { httpStatus: res.status });
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error(`GET ${url}: body over ${MAX_BYTES} bytes`);
  const body = await res.text();
  if (body.length > MAX_BYTES) throw new Error(`GET ${url}: body over ${MAX_BYTES} bytes`);
  return { key: url, url, body, contentType: res.headers.get("content-type") ?? "", status: res.status };
}
