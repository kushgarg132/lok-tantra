import { createHash } from "crypto";
import { prisma } from "@/lib/db";
import type { RawDoc } from "./types";

export const hashDoc = (doc: RawDoc) => createHash("sha256").update(doc.body).digest("hex");

/** Docs whose content hash differs from the stored SourceSnapshot (new docs included). */
export async function changedDocs(source: string, docs: RawDoc[]): Promise<RawDoc[]> {
  if (docs.length === 0) return [];
  const snaps = await prisma.sourceSnapshot.findMany({
    where: { source, key: { in: docs.map((d) => d.key) } }, select: { key: true, contentHash: true },
  });
  const known = new Map(snaps.map((s) => [s.key, s.contentHash]));
  return docs.filter((d) => known.get(d.key) !== hashDoc(d));
}

/** Called only after the run's proposals are stored, so a crash re-parses next time. */
export async function saveSnapshots(source: string, docs: RawDoc[], fetchedAt: Date): Promise<void> {
  await prisma.$transaction(docs.map((d) => {
    const data = { url: d.url, contentHash: hashDoc(d), fetchedAt };
    return prisma.sourceSnapshot.upsert({ where: { source_key: { source, key: d.key } }, create: { source, key: d.key, ...data }, update: data });
  }));
}

const USER_AGENT = "LokTantraUpdater/1.0 (+https://loktantra.161.118.167.148.nip.io)";

/** GET for adapters: 30 s timeout, throws on a non-2xx status. */
export async function httpGet(url: string, accept = "*/*"): Promise<RawDoc & { status: number }> {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: accept }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw Object.assign(new Error(`GET ${url} failed: HTTP ${res.status}`), { httpStatus: res.status });
  return { key: url, url, body: await res.text(), contentType: res.headers.get("content-type") ?? "", status: res.status };
}
