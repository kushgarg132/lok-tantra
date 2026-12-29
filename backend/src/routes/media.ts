import { readFile } from "fs/promises";
import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/auth/guard";
import { getCachedVariants, setCachedVariants, invalidateMediaCache } from "@/lib/media/cache";
import { lenientJson, jsonBody, INVALID_JSON } from "@/lib/http/lenient-json";
import type { EntityType, IngestJobData, MediaVariants } from "@/lib/media/types";
import { photoOf } from "@/lib/data/photo";
import { loadSuppressions, type FactEntity } from "@/lib/data/suppression";
import { PHOTO_DIR, PHOTO_NAME } from "@/lib/media/person-photos";
import { localPath } from "@/lib/media/storage";

const VALID_ENTITY_TYPES = new Set<EntityType>(["person", "party", "institution", "ministry", "court", "constituency"]);
// Story 8.5: media of a hidden Fact entity (or a hidden photo/logo field) is not served, cached or not.
const MEDIA_FACT: Partial<Record<EntityType, [FactEntity, string]>> = {
  person: ["Person", "photoUrl"], party: ["PoliticalParty", "logoUrl"], institution: ["Institution", "logoUrl"],
  ministry: ["Ministry", "logoUrl"], court: ["Court", "logoUrl"],
};

// `type` is checked in the handlers to keep the old messages; `id` is bounded here.
const EntityParams = z.object({ type: z.string(), id: z.string().min(1).max(200) });

const SingleIngestSchema = z.object({
  entityType: z.enum(["person", "party", "institution", "ministry", "court", "constituency"]),
  entityId:   z.string().min(1),
  entityName: z.string().min(1),
  mediaType:  z.enum(["profile", "thumbnail", "logo", "banner", "map", "portrait", "symbol"]).default("profile"),
  hints: z
    .object({
      sansadId:   z.string().optional(),
      stateCode:  z.string().optional(),
      partyAbbr:  z.string().optional(),
      websiteUrl: z.string().url().optional(),
      wikiTitle:  z.string().optional(),
    })
    .optional(),
});

const BatchIngestSchema = z.object({
  batch:         z.enum(["persons", "parties", "refresh"]),
  ids:           z.array(z.string()).optional(),
  olderThanDays: z.number().int().positive().optional(),
});

export const mediaRoutes: FastifyPluginAsyncZod = async (app) => {
  // ingest keeps its own "Invalid JSON body" / "Validation failed" 400s
  lenientJson(app);

  app.get("/media/entity/:type/:id", { schema: { params: EntityParams } }, async (req, reply) => {
    const entityType = req.params.type as EntityType;
    const entityId   = req.params.id;
    if (!VALID_ENTITY_TYPES.has(entityType)) {
      return reply.code(400).send({ error: `Invalid entity type: ${entityType}` });
    }

    const fact = MEDIA_FACT[entityType];
    if (fact && (await loadSuppressions([fact[0]])).has(fact[0], entityId, fact[1])) {
      return reply.code(404).send({ entityType, entityId, variants: null, hasMedia: false });
    }

    const cached = await getCachedVariants(entityType, entityId);
    if (cached) return { entityType, entityId, variants: cached, cached: true };

    // The most recently updated active asset
    const asset = await prisma.mediaAsset.findFirst({
      where:   { entityType, entityId, isActive: true },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true, publicUrl: true, variants: true, mediaType: true, sourceTrust: true,
        isVerified: true, width: true, height: true, format: true, fetchedAt: true,
      },
    });
    if (!asset) {
      return reply.code(404).send({ entityType, entityId, variants: null, hasMedia: false });
    }

    const variants = (asset.variants ?? {}) as MediaVariants;
    await setCachedVariants(entityType, entityId, variants);

    return {
      entityType,
      entityId,
      hasMedia:    true,
      mediaType:   asset.mediaType,
      publicUrl:   asset.publicUrl,
      variants,
      sourceTrust: asset.sourceTrust,
      isVerified:  asset.isVerified,
      dimensions:  { width: asset.width, height: asset.height },
      format:      asset.format,
      fetchedAt:   asset.fetchedAt,
    };
  });

  // A person's stored photo (redesign phase 4a). Only the two names on record are served, so the path never reaches the disk unchecked.
  app.get("/media/photo/:name", { schema: { params: z.object({ name: z.string().max(100) }) } }, async (req, reply) => {
    const { name } = req.params;
    const id = PHOTO_NAME.exec(name)?.[1];
    const photo = id ? await photoOf(id) : null;
    if (!photo || ![photo.small, photo.large].includes(`/api/media/photo/${name}`)) return reply.code(404).send({ error: "Photo not found" });
    const file = await readFile(localPath(`${PHOTO_DIR}/${name}`)).catch(() => null);
    if (!file) return reply.code(404).send({ error: "Photo not found" });
    // Not "immutable": a photo hidden by an admin must leave the CDN within minutes, like every other Fact.
    return reply.header("Cache-Control", "public, max-age=86400, s-maxage=300").type("image/webp").send(file);
  });

  // Soft delete (isActive false). ADMIN only (was unauthenticated in Next; Kush's decision, Story 6.2).
  app.delete("/media/entity/:type/:id", {
    onRequest: requireRole("ADMIN"),
    schema: { params: EntityParams },
  }, async (req, reply) => {
    const entityType = req.params.type as EntityType;
    const entityId   = req.params.id;
    if (!VALID_ENTITY_TYPES.has(entityType)) return reply.code(400).send({ error: "Invalid entity type" });

    await prisma.mediaAsset.updateMany({ where: { entityType, entityId }, data: { isActive: false } });
    await invalidateMediaCache(entityType, entityId);
    return { success: true, entityType, entityId };
  });

  // ADMIN only (was unauthenticated in Next; Kush's decision, Story 6.2).
  app.post("/media/ingest", { onRequest: requireRole("ADMIN") }, async (req, reply) => {
    const body = jsonBody(req.body);
    if (body === INVALID_JSON) return reply.code(400).send({ error: "Invalid JSON body" });

    // etl/queue opens Redis at import: load it (and ingestion, which imports it) only here
    const batchParsed = BatchIngestSchema.safeParse(body);
    if (batchParsed.success) {
      const { batch, ids, olderThanDays } = batchParsed.data;
      const ingestion = await import("@/lib/media/ingestion");
      if (batch === "persons") {
        const { queued } = await ingestion.batchIngestPersonMedia(ids);
        return { queued, batch: "persons" };
      }
      if (batch === "parties") {
        const { queued } = await ingestion.batchIngestPartyMedia(ids);
        return { queued, batch: "parties" };
      }
      return await ingestion.refreshStaleAssets(olderThanDays ?? 30);
    }

    const parsed = SingleIngestSchema.safeParse(body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Validation failed", issues: parsed.error.issues });
    }

    const jobData: IngestJobData = parsed.data;
    const { imageIngestQueue } = await import("@/lib/etl/queue");
    await imageIngestQueue.add("ingest-entity", jobData, {
      jobId: `${jobData.entityType}:${jobData.entityId}:${jobData.mediaType}`,
    });

    return { queued: true, entityType: jobData.entityType, entityId: jobData.entityId, mediaType: jobData.mediaType };
  });
};
