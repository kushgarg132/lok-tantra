import { z } from "zod";
import multipart from "@fastify/multipart";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { auditEvent } from "@/lib/audit/service";
import { checkUpload, importAdapters, ImportInvalid, listImports, removeUpload, sha256, storeUpload, type ImportJob } from "@/lib/updater/import";
import { MAX_IMPORT_BYTES, type ImportMeta } from "@/types/import";

// Manual import API (Story 8.8). Registered inside adminRoutes with prefix "/imports": the ADMIN guard covers it.

class Refused extends Error {
  constructor(readonly status: number, readonly error: string, message: string) { super(message); }
}

/** Control characters out (Postgres JSON refuses NUL) and a bound: these strings reach the audit log even when refused. */
// eslint-disable-next-line no-control-regex
const text = (v: unknown, max = 1024) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);

const FIELDS = ["adapter", "url", "key"] as const;

async function readUpload(req: FastifyRequest) {
  const fields: Partial<Record<(typeof FIELDS)[number], string>> = {};
  let file: { data: Buffer; fileName: string; mime: string } | undefined;
  for await (const part of req.parts()) {
    if (part.type === "file") {
      if (part.fieldname !== "file") throw new Refused(400, "Invalid request", 'the file part must be named "file"');
      file = { data: await part.toBuffer(), fileName: text(part.filename, 255), mime: text(part.mimetype, 200) };
    } else {
      const name = FIELDS.find((f) => f === part.fieldname);
      if (name) fields[name] = text(part.value);
    }
  }
  return { fields, file };
}

/** The HTTP answer for a refused import, or null for an unexpected error (500 via the central handler). */
function outcome(e: unknown): [number, { error: string; reason: string }] | null {
  if (e instanceof Refused) return [e.status, { error: e.error, reason: e.message }];
  if (e instanceof ImportInvalid) return [400, { error: "Invalid import", reason: e.message }];
  const { code, statusCode, message } = e as { code?: string; statusCode?: number; message: string };
  if (code === "FST_REQ_FILE_TOO_LARGE") return [413, { error: "File too large", reason: "a file may have at most 20 MB" }];
  if (statusCode && statusCode >= 400 && statusCode < 500) return [statusCode, { error: "Invalid request", reason: message }];
  return null;
}

export const adminImportsRoutes: FastifyPluginAsyncZod = async (app) => {
  await app.register(multipart, {
    limits: { fileSize: MAX_IMPORT_BYTES, files: 1, fields: 5, fieldSize: 1024, parts: 6 },
  });

  app.get("/", {
    schema: { querystring: z.object({
      limit:  z.coerce.number().int().min(1).max(100).default(50),
      offset: z.coerce.number().int().min(0).default(0),
    }) },
  }, async (req) => listImports(req.query));

  app.get("/adapters", async () => ({ data: importAdapters() }));

  // Every attempt by an admin is audited, accepted or refused; the payload never has file content (AC 2).
  app.post("/", async (req, reply) => {
    const userId = req.user!.id;
    const payload: Record<string, unknown> = {};
    const audit = { action: "updater.import", resource: "UpdateRun", userId, ipAddress: req.ip, payload };
    try {
      // A cross-site form can send multipart but not a custom header: the CSRF defence of the cookie here.
      if (req.headers["x-loktantra-import"] !== "1") throw new Refused(400, "Invalid request", "header x-loktantra-import: 1 is required");
      if (!req.isMultipart()) throw new Refused(415, "Invalid request", "Content-Type must be multipart/form-data");
      const { fields, file } = await readUpload(req);
      Object.assign(payload, fields);
      if (!file) throw new Refused(400, "Invalid request", "a file part is required");
      Object.assign(payload, { fileName: file.fileName, size: file.data.length, sha256: sha256(file.data) });

      const ok = await checkUpload({
        adapter: fields.adapter ?? "", url: fields.url ?? "", key: fields.key || undefined,
        file: file.data, fileName: file.fileName, declaredMime: file.mime,
      });
      const { key, url, contentType } = ok.doc;
      Object.assign(payload, { key, url });
      const importMeta: ImportMeta = { fileName: file.fileName, size: ok.size, sha256: ok.sha256, url, key, uploadedBy: userId };
      const stored = await storeUpload(ok.file, ok.type); // trimmed by the adapter when it trims (Story 8.16)
      let jobId: string;
      try {
        const { sourceSyncQueue } = await import("@/lib/etl/queue"); // opens Redis at import
        const data: ImportJob = { adapterId: ok.adapter, path: stored, key, url, contentType, ext: ok.type, importMeta };
        jobId = String((await sourceSyncQueue.add("import", data, { attempts: 1 })).id); // a retry would need the file, which the run deletes
      } catch (e) {
        await removeUpload(stored);
        throw e;
      }
      await auditEvent({ ...audit, result: "success" });
      return reply.code(202).send({ jobId, adapter: ok.adapter, proposals: ok.proposals, sha256: ok.sha256 });
    } catch (e) {
      const mapped = outcome(e);
      await auditEvent({ ...audit, result: "failure", reason: mapped ? mapped[1].reason : "Internal server error" });
      if (!mapped) throw e;
      return reply.code(mapped[0]).send(mapped[1]);
    }
  });
};
