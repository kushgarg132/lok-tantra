import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getSessionUser } from "@/lib/auth/session";
import { requireRole } from "@/lib/auth/guard";
import { createFlag, hasDuplicateFlag, getPendingFlags, resolveFlag, getFlagStats } from "@/lib/moderation/service";
import { enforceRateLimit } from "@/lib/security/rate-limiter";
import { sanitizeQuery } from "@/lib/security/sanitizer";
import { auditEvent } from "@/lib/audit/service";
import { lenientJson, jsonBody, INVALID_JSON } from "@/lib/http/lenient-json";

const FlagSchema = z.object({
  contentType:    z.string().min(1).max(50),
  contentId:      z.string().min(1).max(200),
  reason:         z.enum(["INACCURATE", "POLITICALLY_BIASED", "MISLEADING", "MISSING_SOURCE", "OUTDATED", "INAPPROPRIATE", "OTHER"]),
  details:        z.string().max(2000).optional(),
  contentSnippet: z.string().max(500).optional(),
});

// The old route capped limit at 200 (parseInt, no validation); now capped at the API maximum of 100.
const QueueQuery = z.object({
  limit:  z.coerce.number().int().min(1).default(50).transform((n) => Math.min(n, 100)),
  offset: z.coerce.number().int().min(0).default(0),
  view:   z.string().max(20).optional(),
});

const RESOLVE_STATUSES = ["RESOLVED_VALID", "RESOLVED_INVALID", "ESCALATED"] as const;
type ResolveStatus = (typeof RESOLVE_STATUSES)[number];
// Checked after the old presence/status messages, so those stay the same.
const ResolveBody = z.object({
  flagId: z.string().min(1).max(64),
  status: z.enum(RESOLVE_STATUSES),
  note:   z.string().max(2000).optional(),
});

export const moderationRoutes: FastifyPluginAsyncZod = async (app) => {
  // Bodies validated in the handlers to keep the old messages (FlagContent / ModerationQueue show them)
  lenientJson(app);

  // Public: anyone may flag content; the session, if any, is recorded.
  app.post("/moderation/flag", async (req, reply) => {
    const ip   = req.ip;
    const user = await getSessionUser(req);

    const rl = await enforceRateLimit(ip, "write");
    if (rl.blocked) return reply.code(429).headers(rl.headers).send({ error: "Too many requests." });

    const body = jsonBody(req.body);
    if (body === INVALID_JSON) return reply.code(400).send({ error: "Invalid request body." });

    const parsed = FlagSchema.safeParse(body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid flag data.", details: parsed.error.flatten() });
    }
    const { contentType, contentId, reason, details, contentSnippet } = parsed.data;

    // Deduplicate: same IP + same content within 1 hour
    if (await hasDuplicateFlag(contentType, contentId, ip)) {
      return reply.code(409).send({ error: "You have already flagged this content recently." });
    }

    const { id } = await createFlag({
      contentType,
      contentId,
      reason,
      details:        details ? sanitizeQuery(details, 2000) : undefined,
      contentSnippet: contentSnippet ? sanitizeQuery(contentSnippet, 500) : undefined,
      userId:         user?.id,
      ipAddress:      ip,
    });

    await auditEvent({
      action:     "flag.create",
      userId:     user?.id,
      resource:   "ContentFlag",
      resourceId: id,
      ipAddress:  ip,
      payload:    { contentType, contentId, reason },
      result:     "success",
    });

    return reply.code(201).send({ id, message: "Thank you for your report. Our team will review it." });
  });

  const moderator = requireRole("MODERATOR", "ADMIN");

  app.get("/moderation/queue", { onRequest: moderator, schema: { querystring: QueueQuery } }, async (req) => {
    const { limit, offset, view } = req.query;
    if (view === "stats") return getFlagStats();
    const flags = await getPendingFlags(limit, offset);
    return { flags, count: flags.length };
  });

  app.patch("/moderation/queue", { onRequest: moderator }, async (req, reply) => {
    const raw = jsonBody(req.body);
    if (raw === INVALID_JSON) return reply.code(400).send({ error: "Invalid body." });

    const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (!obj.flagId || !obj.status) return reply.code(400).send({ error: "flagId and status required." });
    if (!RESOLVE_STATUSES.includes(obj.status as ResolveStatus)) {
      return reply.code(400).send({ error: "Invalid status." });
    }
    const parsed = ResolveBody.safeParse(obj);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid body.", details: parsed.error.flatten() });
    }
    const { flagId, status, note } = parsed.data;

    const userId = req.user!.id;
    await resolveFlag(flagId, userId, status, note);

    await auditEvent({
      action:     "moderation.resolve_flag",
      userId,
      resource:   "ContentFlag",
      resourceId: flagId,
      ipAddress:  req.ip,
      payload:    { status, note },
      result:     "success",
    });

    return { ok: true };
  });
};
