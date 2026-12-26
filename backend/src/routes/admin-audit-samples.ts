import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { auditEvent } from "@/lib/audit/service";
import { listAuditSamples, setAuditVerdict } from "@/lib/data/audit-sample";
import { AUDIT_VERDICTS } from "@/types/audit-sample";

// Accuracy audit (Story 13.2). Registered inside adminRoutes with prefix "/audit-samples": the ADMIN guard covers it.

const JSON_CONTENT_TYPE = /^application\/json\s*(;|$)/i;

export const adminAuditSamplesRoutes: FastifyPluginAsyncZod = async (app) => {
  // A cross-site form cannot send JSON: the CSRF defence of the cookie, as in admin-elections.ts. After the ADMIN guard.
  app.addHook("onRequest", async (req, reply) => {
    if (req.method === "PATCH" && !JSON_CONTENT_TYPE.test(req.headers["content-type"] ?? "")) {
      return reply.code(415).send({ error: "Content-Type must be application/json." });
    }
  });

  app.get("/", {
    schema: { querystring: z.object({
      limit:  z.coerce.number().int().min(1).max(100).default(30),
      offset: z.coerce.number().int().min(0).default(0),
    }) },
  }, async (req) => listAuditSamples(req.query));

  app.patch("/:id", {
    schema: {
      params: z.object({ id: z.string().min(1).max(64) }),
      body:   z.object({
        verdict:         z.enum(AUDIT_VERDICTS),
        secondSourceUrl: z.string().trim().max(2000).url().refine((u) => /^https?:\/\//i.test(u), "Link must be http(s)").optional(),
        note:            z.string().trim().min(1).max(1000).optional(),
      }).refine((b) => b.verdict === "UNVERIFIED" || b.secondSourceUrl, { path: ["secondSourceUrl"], message: "Give the second source's link" }),
    },
  }, async (req, reply) => {
    const { id } = req.params;
    // The audit row carries no link or note: they can name a person who is hidden later.
    const base = { action: "audit-sample.verdict", resource: "AuditSample", resourceId: id, userId: req.user!.id, ipAddress: req.ip };
    const to = req.body.verdict;
    const result = await setAuditVerdict(id, req.body, req.user!.id);
    if (!result || result === "hidden") {
      const [code, error] = result ? [409, "Hidden since the draw: only \"could not verify\" can be recorded"] as const : [404, "Not found"] as const;
      await auditEvent({ ...base, payload: { to }, result: "failure", reason: error });
      return reply.code(code).send({ error });
    }
    await auditEvent({ ...base, payload: { from: result.from, to }, result: "success" });
    return result.sample;
  });
};
