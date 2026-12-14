import type { FastifyPluginAsync } from "fastify";
import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { FastifyAdapter } from "@bull-board/fastify";

export const BULL_BOARD_BASE_PATH = "/api/admin/queues";

/**
 * Bull Board UI and its JSON API. Register it inside the ADMIN-guarded admin plugin with
 * prefix "/queues", so the guard's onRequest hook covers every Bull Board route.
 *
 * lib/etl/queue opens Redis when imported, so the board starts with no queues and loads them
 * on the first request that passed the guard. buildApp (and every route test) stays free of
 * a Redis connection until an admin actually opens the board.
 */
export const adminQueuesRoutes: FastifyPluginAsync = async (app) => {
  const serverAdapter = new FastifyAdapter();
  const { setQueues } = createBullBoard({ queues: [], serverAdapter });
  serverAdapter.setBasePath(BULL_BOARD_BASE_PATH);

  let loaded: Promise<void> | null = null;
  const loadQueues = async () => {
    const { apiFetchQueue, scrapeHtmlQueue, pdfOcrQueue } = await import("@/lib/etl/queue");
    setQueues([
      new BullMQAdapter(apiFetchQueue),
      new BullMQAdapter(scrapeHtmlQueue),
      new BullMQAdapter(pdfOcrQueue),
    ]);
  };
  // Runs after the parent's requireRole hook, so an unauthenticated request never loads the queues.
  app.addHook("onRequest", async () => {
    loaded ??= loadQueues().catch((err) => { loaded = null; throw err; });
    await loaded;
  });

  await app.register(serverAdapter.registerPlugin());
};
