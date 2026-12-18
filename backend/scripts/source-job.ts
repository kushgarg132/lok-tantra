import "@/env";
import { readFileSync } from "fs";
import path from "path";
import { auditEvent } from "@/lib/audit/service";
import { prisma } from "@/lib/db";
import { closeQueues, sourceSyncQueue } from "@/lib/etl/queue";
import { ADAPTERS } from "@/lib/updater/adapters";
import { checkUpload, ImportInvalid, removeUpload, storeUpload, type ImportJob } from "@/lib/updater/import";

// Operator CLI for the source-sync queue (Story 9.2), for when nobody is signed in to /admin/imports:
//   npx tsx scripts/source-job.ts run <adapter>                      queue a run now (the worker runs it, one at a time)
//   npx tsx scripts/source-job.ts import <adapter> <file> <url> [key]  the same checks, job and audit row as POST /api/admin/imports
// The audit row has no user; its payload says `uploadedBy: "cli"`.

async function main() {
  const [cmd, adapter, file, url, key] = process.argv.slice(2);
  if (cmd === "run" && ADAPTERS.some((a) => a.id === adapter && !a.importOnly)) {
    const job = await sourceSyncQueue.add("run", { adapterId: adapter });
    return console.log(`queued run of ${adapter}: job ${job.id}`);
  }
  if (cmd !== "import" || !adapter || !file || !url) throw new Error("usage: source-job.ts run <adapter> | import <adapter> <file> <url> [key]");
  const data = readFileSync(file), fileName = path.basename(file);
  const mime = { ".json": "application/json", ".csv": "text/csv", ".html": "text/html", ".pdf": "application/pdf",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }[path.extname(file).toLowerCase()] ?? "";
  const payload: Record<string, unknown> = { adapter, url, key, fileName, size: data.length, uploadedBy: "cli" };
  try {
    const ok = await checkUpload({ adapter, url, key, file: data, fileName, declaredMime: mime });
    const stored = await storeUpload(ok.file, ok.type);
    const job: ImportJob = { adapterId: ok.adapter, path: stored, key: ok.doc.key, url: ok.doc.url, contentType: ok.doc.contentType, ext: ok.type,
      importMeta: { fileName, size: ok.size, sha256: ok.sha256, url: ok.doc.url, key: ok.doc.key, uploadedBy: "cli" } };
    const queued = await sourceSyncQueue.add("import", job, { attempts: 1 }).catch(async (e) => { await removeUpload(stored); throw e; });
    await auditEvent({ action: "updater.import", resource: "UpdateRun", payload: { ...payload, key: ok.doc.key, sha256: ok.sha256 }, result: "success" });
    console.log(`queued import of ${fileName} (${ok.proposals} proposals): job ${queued.id}`);
  } catch (e) {
    await auditEvent({ action: "updater.import", resource: "UpdateRun", payload, result: "failure", reason: e instanceof ImportInvalid ? e.message : "error" });
    throw e;
  }
}

main().then(
  async () => { await closeQueues(); await prisma.$disconnect(); },
  async (e) => { console.error(e instanceof Error ? e.message : e); await closeQueues(); await prisma.$disconnect(); process.exit(1); },
);
