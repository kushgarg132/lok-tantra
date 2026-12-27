import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { auditEvent } from "@/lib/audit/service";
import { createElection, ELECTION_STATUSES, listElections, setElectionStatus } from "@/lib/data/elections";

// Election status (Story 10.1, AC 4). Registered inside adminRoutes with prefix "/elections": the ADMIN guard covers it.

const JSON_CONTENT_TYPE = /^application\/json\s*(;|$)/i;

export const adminElectionsRoutes: FastifyPluginAsyncZod = async (app) => {
  // A cross-site form cannot send JSON: the CSRF defence of the cookie, as in admin-suppressions.ts. After the ADMIN guard.
  app.addHook("onRequest", async (req, reply) => {
    if ((req.method === "PATCH" || req.method === "POST") && !JSON_CONTENT_TYPE.test(req.headers["content-type"] ?? "")) {
      return reply.code(415).send({ error: "Content-Type must be application/json." });
    }
  });

  app.get("/", {
    schema: { querystring: z.object({
      limit:  z.coerce.number().int().min(1).max(100).default(50),
      offset: z.coerce.number().int().min(0).default(0),
    }) },
  }, async (req) => listElections(req.query));

  // Story 10.7: the results feed reads an Election only once it is on record.
  app.post("/", {
    schema: { body: z.object({
      jurisdiction: z.string().regex(/^[A-Z0-9-]{2,20}$/),
      type:         z.enum(["assembly", "lok_sabha"]),
      year:         z.number().int().min(1950).max(2100),
      kind:         z.enum(["general", "bye"]),
      totalSeats:   z.number().int().min(1).max(600),
    }).strict() },
  }, async (req, reply) => {
    const base = { action: "election.create", resource: "Election", userId: req.user!.id, ipAddress: req.ip, payload: req.body };
    const election = await createElection(req.body);
    if (typeof election === "string") {
      await auditEvent({ ...base, result: "failure", reason: election });
      return election === "exists" ? reply.code(409).send({ error: "This Election is already on record." })
        : reply.code(400).send({ error: "No such Jurisdiction for this type and kind: a State (IN-BR) or IN, or the seat (AC-IN-BR-1) for a bye-election." });
    }
    await auditEvent({ ...base, resourceId: election.id, result: "success" });
    return reply.code(201).send(election);
  });

  app.patch("/:id/status", {
    schema: {
      params: z.object({ id: z.string().min(1).max(64) }),
      body:   z.object({ status: z.enum(ELECTION_STATUSES) }),
    },
  }, async (req, reply) => {
    const { id } = req.params;
    const { status } = req.body;
    const base = { action: "election.status", resource: "Election", resourceId: id, userId: req.user!.id, ipAddress: req.ip };
    const result = await setElectionStatus(id, status);
    if (!result) {
      await auditEvent({ ...base, payload: { to: status }, result: "failure", reason: "Not found" });
      return reply.code(404).send({ error: "Not found" });
    }
    await auditEvent({ ...base, payload: { from: result.from, to: status }, result: "success" });
    return result.election;
  });
};
