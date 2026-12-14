import "@/env";
import { buildApp } from "@/app";
import { prisma } from "@/lib/db";
import { closeNeo4jDriver } from "@/lib/neo4j/driver";
import { runClosers } from "@/lib/lifecycle/closers";

// Docker gives 10 s between SIGTERM and SIGKILL: exit on our own before that.
const SHUTDOWN_TIMEOUT_MS = 8_000;

async function main() {
  const app = await buildApp({ logger: true });
  const port = Number(process.env.PORT ?? 4000);
  await app.listen({ host: "0.0.0.0", port });

  // docker stop sends SIGTERM, Ctrl-C sends SIGINT. A second signal exits at once.
  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) { console.warn(`[server] ${signal} again, exiting now`); process.exit(1); }
    stopping = true;
    const timer = setTimeout(() => { console.error("[server] shutdown timed out"); process.exit(1); }, SHUTDOWN_TIMEOUT_MS);
    timer.unref();
    let code = 0;
    try { await app.close(); } catch (err) { console.error("[server] app.close failed", err); code = 1; }
    // The rate limiter's Redis client closes in app.close(); BullMQ queues and their connection
    // close through runClosers() if a route loaded lib/etl/queue. Other lazily created Redis
    // singletons (lib/security/rate-limiter, media cache, metrics, logger) have no closer:
    // process.exit below drops them.
    await Promise.allSettled([prisma.$disconnect(), closeNeo4jDriver(), runClosers()]);
    process.exit(code);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("[server] failed to start", err);
  process.exit(1);
});
