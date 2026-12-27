import { createHash, randomUUID } from "crypto";
import { mkdir, readdir, rm, stat, writeFile } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/db";
import { IMPORT_TYPES, type ImportMeta, type ImportType } from "@/types/import";
import { ADAPTERS } from "./adapters";
import { AdapterSchemaError, assertProposals, ImportInvalid } from "./contract";
import { changedDocs } from "./fetch";
import { openReviewCount, reviewQueuePauseAt } from "./review";
import type { Proposal, RawDoc, SourceAdapter } from "./types";

// Manual import (Story 8.8, D34): an admin uploads a file of a Source we cannot fetch. The API checks it here and queues
// it on source-sync; the worker runs the normal pipeline on it, so an import never overlaps a run of the same adapter.

export { ImportInvalid };

/** Data of an `import` job on the source-sync queue. */
export interface ImportJob { adapterId: string; path: string; key: string; url: string; contentType: string; ext: ImportType; importMeta: ImportMeta }

const MIMES: Record<ImportType, readonly string[]> = {
  csv:  ["text/csv", "application/csv", "text/plain", "application/vnd.ms-excel"], // the last is what Windows with Excel sends for .csv
  json: ["application/json", "text/json", "application/sparql-results+json"],
  html: ["text/html", "application/xhtml+xml"],
  pdf:  ["application/pdf"],
  xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
};
const MAGIC: Partial<Record<ImportType, string>> = { pdf: "%PDF-", xlsx: "PK\x03\x04" };
const KEY = /^[\w.:/-]{1,200}$/;

/** The document an adapter parses: text types as UTF-8 in `body`, binary types in `bytes`. Throws ImportInvalid when the content is not of that type. */
export function buildDoc(type: ImportType, file: Buffer, d: { key: string; url: string; contentType: string }): RawDoc {
  const notType = () => new ImportInvalid(`the file content is not ${type}`);
  const magic = MAGIC[type];
  if (magic) {
    if (file.subarray(0, magic.length).toString("latin1") !== magic) throw notType();
    return { ...d, body: "", bytes: file };
  }
  let body: string;
  try { body = new TextDecoder("utf-8", { fatal: true }).decode(file); } catch { throw new ImportInvalid("the file is not valid UTF-8 text"); }
  if (body.includes("\0")) throw notType();
  if (type === "json") { try { JSON.parse(body); } catch { throw notType(); } }
  return { ...d, body };
}

function httpUrl(url: string): string {
  if (url.length <= 500) {
    try {
      const u = new URL(url);
      // The url is published as the row's source link (Story 9.2): never with credentials in it.
      if ((u.protocol === "http:" || u.protocol === "https:") && !u.username && !u.password) return u.href;
    } catch { /* below */ }
  }
  throw new ImportInvalid("url must be an http(s) address of at most 500 characters");
}

export interface Upload { adapter: string; file: Buffer; fileName: string; declaredMime: string; url: string; key?: string }

/** Every check of an upload, up to a trial parse. Writes nothing (an adapter's parse may read the DB). */
export async function checkUpload(u: Upload, adapters: readonly SourceAdapter[] = ADAPTERS) {
  const adapter = adapters.find((a) => a.id === u.adapter);
  if (!adapter) throw new ImportInvalid("unknown adapter");
  const { ext, name } = path.parse(u.fileName);
  const type = IMPORT_TYPES.find((t) => `.${t}` === ext.toLowerCase());
  if (!type) throw new ImportInvalid(`the file name must end in ${IMPORT_TYPES.map((t) => `.${t}`).join(", ")}`);
  if (!adapter.importTypes?.includes(type)) {
    throw new ImportInvalid(adapter.importTypes?.length ? `${adapter.id} imports ${adapter.importTypes.join(", ")}, not ${type}` : `${adapter.id} does not take imports`);
  }
  const contentType = u.declaredMime.split(";")[0].trim().toLowerCase();
  if (!MIMES[type].includes(contentType)) throw new ImportInvalid(`a .${type} file cannot be sent as ${contentType || "an unknown type"}`);
  const url = httpUrl(u.url);
  if (!u.key && adapter.importKey) throw new ImportInvalid(`key is required: ${adapter.importKey}`);
  const key = u.key || name;
  if (!KEY.test(key)) throw new ImportInvalid("key must be 1 to 200 letters, digits or _ . : / - (default: the file name without its extension)");
  if (adapter.pauseImports) {
    const open = await openReviewCount(), limit = reviewQueuePauseAt();
    if (open >= limit) throw new ImportInvalid(`the Review Queue has ${open} open items (${adapter.id} waits at ${limit}): work through them first, then upload this file`);
  }
  let doc = buildDoc(type, u.file, { key, url, contentType });

  let proposals: Proposal[];
  try {
    if (adapter.importBody && !doc.bytes) doc = { ...doc, body: await adapter.importBody(doc.body) };
    proposals = await adapter.parse(doc);
    assertProposals(adapter, key, proposals);
  } catch (e) {
    if (e instanceof AdapterSchemaError) throw new ImportInvalid(e.message); // names the path, never the value
    if (e instanceof ImportInvalid) throw e; // an adapter's own reason, written not to quote personal data (hand-entry)
    if (e instanceof Error && e.name.startsWith("PrismaClient")) throw e; // our database, not the file
    throw new ImportInvalid(`${adapter.id} could not parse this file`); // a parser's own message may quote the content
  }
  if (!proposals.length) throw new ImportInvalid("nothing to import: the file holds no change for this adapter");
  // The run skips a document it has already processed, so queueing it would report success and do nothing.
  if (!(await changedDocs(adapter.id, [doc])).length) throw new ImportInvalid("this file was already processed for this key: look for its changes in the Review Queue");
  // `file`: what to store, the trimmed text when the adapter trims; size and sha256 stay those of the upload.
  const file = adapter.importBody && !doc.bytes ? Buffer.from(doc.body, "utf8") : u.file;
  return { adapter: adapter.id, type, doc, file, proposals: proposals.length, size: u.file.length, sha256: sha256(u.file) };
}

export const sha256 = (file: Buffer) => createHash("sha256").update(file).digest("hex");

/** Shared by the API (writes) and the worker (reads, then deletes): a volume on the VM. */
export const importDir = () => path.resolve(process.env.IMPORT_DIR || "./tmp/imports");

/** Stores an upload under a random name; the client's file name never reaches the path. */
export async function storeUpload(file: Buffer, type: ImportType): Promise<string> {
  const target = path.join(importDir(), `${randomUUID()}.${type}`);
  await mkdir(importDir(), { recursive: true });
  await writeFile(target, file, { mode: 0o600 });
  return target;
}

/** The stored file of a job, always inside IMPORT_DIR whatever path the job data holds. */
export const uploadPath = (file: string) => path.join(importDir(), path.basename(file));

export const removeUpload = (file: string) => rm(file, { force: true });

const UPLOAD_MAX_AGE_MS = 7 * 86_400_000;
/** Deletes files whose job never ran (queue drained, adapter removed, worker killed twice). Returns how many. */
export async function sweepUploads(now = Date.now()): Promise<number> {
  const names = await readdir(importDir()).catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return []; throw e; });
  let n = 0;
  for (const name of names) {
    const file = path.join(importDir(), name);
    if (now - (await stat(file)).mtimeMs > UPLOAD_MAX_AGE_MS) { await removeUpload(file); n++; }
  }
  return n;
}

export async function listImports(q: { limit: number; offset: number }) {
  const where = { trigger: "import" };
  const [data, total] = await prisma.$transaction([
    prisma.updateRun.findMany({
      where, take: q.limit, skip: q.offset, orderBy: { startedAt: "desc" },
      select: { id: true, source: true, status: true, heldReason: true, startedAt: true, finishedAt: true, importMeta: true },
    }),
    prisma.updateRun.count({ where }),
  ]);
  return { data, total, limit: q.limit, offset: q.offset };
}

/** Adapters that take imports, for the admin form. */
export const importAdapters = (adapters: readonly SourceAdapter[] = ADAPTERS) =>
  adapters.filter((a) => a.importTypes?.length).map((a) => ({ id: a.id, importTypes: a.importTypes!, needsKey: !!a.importKey, keyHint: a.importKey ?? null }));
