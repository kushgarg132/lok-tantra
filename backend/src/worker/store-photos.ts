import { Queue, Worker } from "bullmq";
import { redisConnection } from "@/lib/etl/queue";
import { storePhotos } from "@/lib/media/person-photos";
import { createLogger } from "@/lib/observability/logger";

// Redesign phase 4a: once a day, photos found since yesterday are checked and stored (lib/media/person-photos.ts).

export const STORE_PHOTOS_QUEUE = "store-photos";
const log = createLogger("QUEUE:store-photos");

export function startStorePhotosWorker(): { worker: Worker; queue: Queue } {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const connection = redisConnection as any;
  const queue = new Queue(STORE_PHOTOS_QUEUE, { connection, defaultJobOptions: { removeOnComplete: 30, removeOnFail: 100 } });
  const worker = new Worker(STORE_PHOTOS_QUEUE, () => storePhotos(), { connection, concurrency: 1 });
  worker.on("error", (err) => log.error("store-photos worker error", { error: err.message }));
  queue.upsertJobScheduler("store-photos-daily", { pattern: "10 5 * * *", tz: "Asia/Kolkata" }, { name: "store" })
    .catch((e: Error) => log.error("photo storage not scheduled", { error: e.message }));
  return { worker, queue };
}
