import { config } from "dotenv"; config({ path: ".env.local" }); config();
import { buildApp } from "@/app";
import { prisma } from "@/lib/db";
import { closeNeo4jDriver } from "@/lib/neo4j/driver";

async function main() {
  const app = await buildApp({ logger: true });
  const port = Number(process.env.PORT ?? 4000);
  await app.listen({ host: "0.0.0.0", port });

  // docker stop sends SIGTERM, Ctrl-C sends SIGINT.
  const shutdown = async () => {
    await app.close();
    await Promise.allSettled([prisma.$disconnect(), closeNeo4jDriver()]);
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[server] failed to start", err);
  process.exit(1);
});
