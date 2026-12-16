import { z } from "zod";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { auditEvent } from "@/lib/audit/service";
import { FACT_ENTITIES } from "@/lib/data/suppression";
import {
  createSuppression, deleteSuppression, listSuppressions, SuppressionConflict, SuppressionInvalid, SuppressionNotFound,
} from "@/lib/data/suppression-admin";

// Admin Hide API (Story 8.6). Registered inside adminRoutes with prefix "/suppressions": the ADMIN guard covers it.

function outcome(e: unknown): [number, { error: string; reason?: string }] | null {
  if (e instanceof SuppressionNotFound) return [404, { error: "Not found" }];
  if (e instanceof SuppressionConflict) return [409, { error: "Already hidden", reason: e.message }];
  if (e instanceof SuppressionInvalid) return [400, { error: "Invalid request", reason: e.message }];
  return null;
}

type Result = { id: string; ref: string; field: string; reason: string; noticeRef: string | null };

/** Runs one action and writes its AuditLog row, success or failure. The Suppression id is known only after a create. */
async function act<T extends Result>(
  req: FastifyRequest, reply: FastifyReply, action: string, payload: Record<string, unknown>, resourceId: string | undefined,
  fn: () => Promise<T>,
) {
  const base = { action, resource: "Suppression", userId: req.user!.id, ipAddress: req.ip, payload };
  try {
    const result = await fn();
    const { ref, field, reason, noticeRef } = result; // the stored row: create and delete log the same fields (AC 3)
    await auditEvent({ ...base, payload: { ref, field, reason, noticeRef }, resourceId: result.id, result: "success" });
    return result;
  } catch (e) {
    const mapped = outcome(e);
    await auditEvent({ ...base, resourceId, result: "failure", reason: mapped ? mapped[1].reason ?? mapped[1].error : "Internal server error" });
    if (!mapped) throw e;
    return reply.code(mapped[0]).send(mapped[1]);
  }
}

const JSON_CONTENT_TYPE = /^application\/json\s*(;|$)/i;

export const adminSuppressionsRoutes: FastifyPluginAsyncZod = async (app) => {
  // A cross-site form cannot send JSON: the CSRF defence of the cookie, as in admin-updates.ts. After the ADMIN guard.
  app.addHook("onRequest", async (req, reply) => {
    if (req.method === "POST" && !JSON_CONTENT_TYPE.test(req.headers["content-type"] ?? "")) {
      return reply.code(415).send({ error: "Content-Type must be application/json." });
    }
  });

  app.get("/", {
    schema: { querystring: z.object({
      entityType: z.enum(FACT_ENTITIES).optional(),
      limit:      z.coerce.number().int().min(1).max(100).default(50),
      offset:     z.coerce.number().int().min(0).default(0),
    }) },
  }, async (req) => listSuppressions(req.query));

  app.post("/", {
    schema: { body: z.object({
      ref:       z.string().trim().min(1).max(200),
      reason:    z.string().trim().min(1).max(500),
      noticeRef: z.string().trim().max(200).optional(),
    }) },
  }, async (req, reply) => {
    const { ref, reason, noticeRef } = req.body;
    reply.code(201); // act() overrides it on a mapped failure
    return act(req, reply, "suppression.create", { ref, reason, noticeRef: noticeRef || null }, undefined,
      () => createSuppression({ ref, reason, noticeRef, userId: req.user!.id }));
  });

  app.delete("/:id", { schema: { params: z.object({ id: z.string().min(1).max(64) }) } }, async (req, reply) =>
    act(req, reply, "suppression.delete", {}, req.params.id, () => deleteSuppression(req.params.id, req.user!.id)));
};
