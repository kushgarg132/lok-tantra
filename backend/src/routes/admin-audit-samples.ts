import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { auditEvent } from "@/lib/audit/service";
import { drawDistrictSample, listAuditSamples, listDistrictGates, setAuditVerdict } from "@/lib/data/audit-sample";
import { AUDIT_VERDICTS } from "@/types/audit-sample";

// Accuracy audit (Story 13.2) and the District Audit Gate (Story 11.3). Registered inside adminRoutes with prefix "/audit-samples": the ADMIN guard covers it.

const StateCode = z.string().regex(/^IN-[A-Z]{2}$/, "A State code, such as IN-RJ");
const JSON_CONTENT_TYPE = /^application\/json\s*(;|$)/i;

export const adminAuditSamplesRoutes: FastifyPluginAsyncZod = async (app) => {
  // A cross-site form cannot send JSON: the CSRF defence of the cookie, as in admin-elections.ts. After the ADMIN guard.
  app.addHook("onRequest", async (req, reply) => {
    if ((req.method === "PATCH" || req.method === "POST") && !JSON_CONTENT_TYPE.test(req.headers["content-type"] ?? "")) {
      return reply.code(415).send({ error: "Content-Type must be application/json." });
    }
  });

  app.get("/", {
    schema: { querystring: z.object({
      state:  StateCode.optional(), // the District samples of a State; without it the monthly draws
      limit:  z.coerce.number().int().min(1).max(100).default(30),
      offset: z.coerce.number().int().min(0).default(0),
    }) },
  }, async (req) => listAuditSamples(req.query));

  // At most one row per State, so no paging.
  app.get("/districts", async () => ({ data: await listDistrictGates() }));

  app.post("/districts", { schema: { body: z.object({ state: StateCode }).strict() } }, async (req, reply) => {
    const { state } = req.body;
    const base = { action: "audit-sample.draw", resource: "AuditSample", resourceId: state, userId: req.user!.id, ipAddress: req.ip };
    const result = await drawDistrictSample(state);
    if (typeof result === "string") {
      const [code, error] = {
        unknown: [404, "No such State"], unfinished: [409, "Give every holder of the last sample a verdict first"], "no-holders": [409, "No current District holder with a Source"],
      }[result] as [404 | 409, string];
      await auditEvent({ ...base, result: "failure", reason: error });
      return reply.code(code).send({ error });
    }
    await auditEvent({ ...base, payload: result, result: "success" });
    return reply.code(201).send(result);
  });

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
