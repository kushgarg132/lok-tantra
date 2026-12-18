import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { factRefError, fileReport, reportStatus, ReportCapReached, ReportFactNotFound, ReportsPaused } from "@/lib/updater/report";

// Error report intake (Story 13.4, D19). Public, no login. Rate class "report" (5/min/IP) in lib/security/route-class.ts.
// Nothing here stores the IP or calls auditEvent (which records it): the IP lives only in the rate-limit window.

const JSON_CONTENT_TYPE = /^application\/json\s*(;|$)/i;
const HONEYPOT = "website";

const Body = z.object({
  ref:   z.string().trim().min(1).max(200).superRefine((ref, ctx) => {
    const why = factRefError(ref);
    if (why) ctx.addIssue({ code: z.ZodIssueCode.custom, message: why });
  }),
  value: z.string().trim().max(500).optional(),
  link:  z.string().trim().max(2000).url().refine((u) => /^https?:\/\//i.test(u), "Link must be http(s)").optional(),
  note:  z.string().trim().max(2000).optional(),
  [HONEYPOT]: z.string().max(2000).optional(),
}).refine((b) => !!(b.value || b.note), { message: "Give the correct value or a note", path: ["value"] });

export const reportsRoutes: FastifyPluginAsyncZod = async (app) => {
  // JSON only, as on the auth routes: a cross-site form cannot send it.
  app.addHook("onRequest", async (req, reply) => {
    if (req.method === "POST" && !JSON_CONTENT_TYPE.test(req.headers["content-type"] ?? "")) {
      return reply.code(415).send({ error: "Content-Type must be application/json." });
    }
  });

  app.post("/reports", {
    logLevel: "warn", // no access-log line: it would pair the request with the reader's IP
    // Before validation, so a bot's filled honeypot is dropped whatever else it sent.
    preValidation: async (req, reply) => {
      const trap = (req.body as Record<string, unknown> | null)?.[HONEYPOT];
      if (typeof trap === "string" ? trap.trim() : trap) return reply.code(204).send();
    },
    schema: { body: Body },
  }, async (req, reply) => {
    try {
      const { token } = await fileReport(req.body);
      return reply.code(201).send({ token });
    } catch (e) {
      if (e instanceof ReportFactNotFound) return reply.code(404).send({ error: "Fact not found" });
      if (e instanceof ReportCapReached) return reply.code(409).send({ error: "This fact already has the maximum number of open reports." });
      if (e instanceof ReportsPaused) return reply.code(503).send({ error: "Reports are paused until tomorrow. Please try again then." });
      throw e;
    }
  });

  app.get("/reports/:token", {
    logLevel: "warn", // the token is in the URL: keep it out of the access log
    schema: { params: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }) },
  }, async (req, reply) => {
    const status = await reportStatus(req.params.token);
    return status ?? reply.code(404).send({ error: "Not found" });
  });
};
