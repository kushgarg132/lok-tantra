import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getSessionUser } from "@/lib/auth/session";
import { getRateMultiplier } from "@/lib/auth/permissions";
import { retrieveRelevantChunks } from "@/lib/rag/knowledge";
import { generateResponse } from "@/lib/rag/generator";
import { enforceRateLimit } from "@/lib/security/rate-limiter";
import { sanitizeQuery } from "@/lib/security/sanitizer";
import { autoCheckResponse } from "@/lib/moderation/service";
import { auditEvent } from "@/lib/audit/service";
import { lenientJson, jsonBody, INVALID_JSON } from "@/lib/http/lenient-json";

const RequestSchema = z.object({
  message: z.string().min(1).max(2000).trim(),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) }))
    .max(12)
    .optional()
    .default([]),
});

export const assistantRoutes: FastifyPluginAsyncZod = async (app) => {
  // Body validated in the handler, after the per-user AI limit, with the old "Invalid JSON" /
  // "Invalid request" messages (GovernanceAssistant shows them).
  lenientJson(app);

  app.post("/assistant", async (req, reply) => {
    const ip   = req.ip;
    const user = await getSessionUser(req);

    // Per-user AI limit on top of the route-class limit; signed-in users get a role multiplier
    const rl = await enforceRateLimit(user?.id ?? ip, "ai", getRateMultiplier(user?.role));
    if (rl.blocked) {
      return reply.code(429).headers(rl.headers)
        .send({ error: "AI assistant rate limit reached. Please wait a moment." });
    }

    const body = jsonBody(req.body);
    if (body === INVALID_JSON) return reply.code(400).send({ error: "Invalid JSON" });

    const parsed = RequestSchema.safeParse(body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid request", details: parsed.error.issues });
    }

    const { message, history } = parsed.data;
    const sanitizedMessage = sanitizeQuery(message, 2000);
    const chunks   = retrieveRelevantChunks(sanitizedMessage, 5);
    const response = await generateResponse(sanitizedMessage, history, chunks);

    // Neutrality check on the AI response before returning
    const check = autoCheckResponse(response.answer ?? "");
    if (!check.safe) {
      await auditEvent({
        action:    "assistant.neutrality_block",
        userId:    user?.id,
        ipAddress: ip,
        payload:   { issues: check.issues.slice(0, 3), score: check.neutralityScore },
        result:    "blocked",
        reason:    "Neutrality scanner flagged response",
      });
      return {
        ...response,
        answer:     "I can provide factual constitutional information on this topic. Please ask about a specific constitutional article, law, or official government process.",
        disclaimer: "LokTantra only provides constitutionally grounded, politically neutral civic information.",
      };
    }

    // Disclaimer when issues were found but not severe enough to block
    return check.disclaimer ? { ...response, disclaimer: check.disclaimer } : response;
  });
};
