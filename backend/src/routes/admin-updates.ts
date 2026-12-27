import { z } from "zod";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { auditEvent } from "@/lib/audit/service";
import {
  approve, approveRun, listHeldRuns, listProposals, pickCandidate, reject, rejectRun, undoProposal,
} from "@/lib/updater/review";
import { approveBatch, listBatches, undoBatch } from "@/lib/updater/bulk";
import { drawSpotCheck } from "@/lib/updater/spot-check";
import { duplicateReport, listMerges, mergePeople, previewMerge, undoMerge } from "@/lib/updater/merge";
import { reportCountsByParty } from "@/lib/updater/report";
import { ReviewConflict, ReviewInvalid, ReviewNotFound, ReviewRejected, ReviewStale } from "@/lib/updater/review-errors";

// Review Queue API (Story 5.3). Registered inside adminRoutes with prefix "/updates": the ADMIN guard covers it.

const Id = z.string().min(1).max(64);
const Page = {
  limit:  z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
};
const Note = z.string().max(500).optional();

/** The HTTP answer for a review outcome, or null for an unexpected error (500 via the central handler). */
function outcome(e: unknown): [number, { error: string; reason?: string }] | null {
  if (e instanceof ReviewNotFound) return [404, { error: "Not found" }];
  if (e instanceof ReviewStale) return [409, { error: "Changed", reason: e.message }];
  if (e instanceof ReviewConflict) return [409, { error: "Already handled" }];
  if (e instanceof ReviewRejected) return [422, { error: "Not applied", reason: e.message }];
  if (e instanceof ReviewInvalid) return [400, { error: "Invalid request", reason: e.message }];
  return null;
}

/** Runs one review action and writes its AuditLog row, success or failure (AC 5). */
async function act<T>(
  req: FastifyRequest, reply: FastifyReply,
  audit: { action: string; resource: "ChangeProposal" | "UpdateRun" | "ReviewBatch" | "Person" | "MergeLog"; resourceId: string; payload?: Record<string, unknown> },
  fn: () => Promise<T>,
) {
  const base = { ...audit, userId: req.user!.id, ipAddress: req.ip };
  try {
    const result = await fn();
    await auditEvent({ ...base, payload: { ...audit.payload, ...(result && typeof result === "object" ? { result } : {}) }, result: "success" });
    return result ?? { ok: true };
  } catch (e) {
    const mapped = outcome(e);
    await auditEvent({ ...base, result: "failure", reason: mapped ? mapped[1].reason ?? mapped[1].error : "Internal server error" });
    if (!mapped) throw e;
    return reply.code(mapped[0]).send(mapped[1]);
  }
}

const JSON_CONTENT_TYPE = /^application\/json\s*(;|$)/i;

export const adminUpdatesRoutes: FastifyPluginAsyncZod = async (app) => {
  // A JSON content type cannot be sent by a cross-site form: the CSRF defence of the cookie, as on the auth routes.
  // Runs after the parent's ADMIN guard, so unauthenticated requests still get 401.
  app.addHook("onRequest", async (req, reply) => {
    if (req.method === "POST" && !JSON_CONTENT_TYPE.test(req.headers["content-type"] ?? "")) {
      return reply.code(415).send({ error: "Content-Type must be application/json." });
    }
  });

  app.get("/", {
    schema: { querystring: z.object({
      view:       z.enum(["review", "applied"]).default("review"),
      source:     z.string().max(100).optional(),
      entityType: z.string().max(50).optional(),
      ...Page,
    }) },
  }, async (req) => listProposals(req.query));

  // Story 13.6: open error reports by the reported Person's party; bounded by the number of parties, not paginated.
  app.get("/report-counts", async () => reportCountsByParty());

  app.get("/runs", { schema: { querystring: z.object(Page) } }, async (req) => listHeldRuns(req.query));

  // Two Person rows for one human (Story 10.6): the pairs that look alike, both side by side, the merge and its undo.
  app.get("/duplicates", async () => duplicateReport());

  app.get("/merges", { schema: { querystring: z.object(Page) } }, async (req) => listMerges(req.query));

  const Pair = z.object({ keepId: Id, dropId: Id });
  app.get("/merges/preview", { schema: { querystring: Pair } }, async (req, reply) => {
    try { return await previewMerge(req.query.keepId, req.query.dropId); } catch (e) {
      const mapped = outcome(e);
      if (!mapped) throw e;
      return reply.code(mapped[0]).send(mapped[1]);
    }
  });

  app.post("/merges", { schema: { body: Pair } }, async (req, reply) => act(req, reply, {
    action: "updates.merge_people", resource: "Person", resourceId: req.body.keepId, payload: { droppedId: req.body.dropId },
  }, () => mergePeople(req.body.keepId, req.body.dropId, req.user!.id)));

  app.post("/merges/:id/undo", { schema: { params: z.object({ id: Id }) } }, async (req, reply) => act(req, reply, {
    action: "updates.merge_undo", resource: "MergeLog", resourceId: req.params.id,
  }, () => undoMerge(req.params.id, req.user!.id)));

  app.post("/:id/approve", {
    schema: {
      params: z.object({ id: Id }),
      body: z.object({
        after: z.record(z.string().max(100), z.union([z.string().max(2000), z.boolean(), z.number().finite(), z.null()])).optional(),
        note:  Note,
        afterHash:    z.string().max(64).optional(), // what the reviewer saw (Story 5.7)
        allowPending: z.boolean().optional(),        // approve although the AI field is still pending
      }).default({}),
    },
  }, async (req, reply) => {
    const { after, note, afterHash, allowPending } = req.body;
    const edited = !!after && Object.keys(after).length > 0;
    return act(req, reply, {
      action: edited ? "updates.edit_approve" : "updates.approve", resource: "ChangeProposal", resourceId: req.params.id,
      payload: { ...(edited ? { edits: after } : {}), ...(note ? { note } : {}), ...(allowPending ? { allowPending } : {}) },
    }, () => approve(req.params.id, req.user!.id, after ?? {}, note, { afterHash, allowPending }));
  });

  app.post("/:id/reject", {
    schema: { params: z.object({ id: Id }), body: z.object({ note: Note }).default({}) },
  }, async (req, reply) => act(req, reply, {
    action: "updates.reject", resource: "ChangeProposal", resourceId: req.params.id, payload: req.body.note ? { note: req.body.note } : {},
  }, () => reject(req.params.id, req.user!.id, req.body.note)));

  app.post("/:id/candidate", {
    schema: { params: z.object({ id: Id }), body: z.object({ personId: Id }) },
  }, async (req, reply) => act(req, reply, {
    action: "updates.pick_candidate", resource: "ChangeProposal", resourceId: req.params.id, payload: { personId: req.body.personId },
  }, () => pickCandidate(req.params.id, req.body.personId, req.user!.id)));

  app.post("/:id/undo", { schema: { params: z.object({ id: Id }) } }, async (req, reply) => act(req, reply, {
    action: "updates.undo", resource: "ChangeProposal", resourceId: req.params.id,
  }, () => undoProposal(req.params.id, req.user!.id)));

  app.post("/runs/:runId/approve", { schema: { params: z.object({ runId: Id }) } }, async (req, reply) => act(req, reply, {
    action: "updates.run_approve", resource: "UpdateRun", resourceId: req.params.runId,
  }, () => approveRun(req.params.runId)));

  // Bulk approval of one group of a held run, only after its spot-check (Story 8.10).
  app.post("/runs/:runId/spot-check", {
    schema: {
      params: z.object({ runId: Id }),
      body: z.object({ entityType: z.string().min(1).max(50), op: z.string().min(1).max(20), reviewGroup: z.string().max(100).default("") }),
    },
  }, async (req, reply) => act(req, reply, {
    action: "updates.spot_check", resource: "UpdateRun", resourceId: req.params.runId, payload: req.body,
  }, () => drawSpotCheck({ runId: req.params.runId, ...req.body }, req.user!.id)));

  app.get("/batches", { schema: { querystring: z.object(Page) } }, async (req) => listBatches(req.query));

  app.post("/batches/:id/approve", { schema: { params: z.object({ id: Id }) } }, async (req, reply) => act(req, reply, {
    action: "updates.bulk_approve", resource: "ReviewBatch", resourceId: req.params.id,
  }, () => approveBatch(req.params.id, req.user!.id)));

  app.post("/batches/:id/undo", { schema: { params: z.object({ id: Id }) } }, async (req, reply) => act(req, reply, {
    action: "updates.bulk_undo", resource: "ReviewBatch", resourceId: req.params.id,
  }, () => undoBatch(req.params.id, req.user!.id)));

  app.post("/runs/:runId/reject", {
    schema: { params: z.object({ runId: Id }), body: z.object({ note: Note }).default({}) },
  }, async (req, reply) => act(req, reply, {
    action: "updates.run_reject", resource: "UpdateRun", resourceId: req.params.runId, payload: req.body.note ? { note: req.body.note } : {},
  }, () => rejectRun(req.params.runId, req.user!.id, req.body.note)));
};
