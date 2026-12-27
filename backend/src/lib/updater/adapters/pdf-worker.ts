import { Worker } from "node:worker_threads";

// Run in a Worker: pdf-parse 1.1.1 bundles pdf.js 1.10 (2017), which has no size or time limit of its own. The Worker has a
// heap cap and is terminated on timeout, so a hostile or huge PDF cannot stall or exhaust the process.

/** Runs `code` (it reads `workerData.bytes` and posts `{ value }` or `{ error }`) on a PDF. */
export function inPdfWorker<T>(code: string, bytes: Uint8Array, data: object, timeoutMs: number, heapMb = 256): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    // A fresh copy: pdf.js reads the whole underlying ArrayBuffer, and Node's small Buffers share a pool.
    const w = new Worker(code, { eval: true, workerData: { ...data, bytes: new Uint8Array(bytes) }, stdout: true, stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: heapMb, maxYoungGenerationSizeMb: 32 } });
    const done = (f: () => void) => { clearTimeout(timer); void w.terminate(); f(); };
    const timer = setTimeout(() => done(() => reject(new Error("PDF text timed out"))), timeoutMs);
    w.once("message", (m: { value?: T; error?: string }) => done(() => (m.error !== undefined ? reject(new Error(m.error)) : resolve(m.value as T))));
    w.once("error", (e) => done(() => reject(e)));
    w.once("exit", (c) => done(() => reject(new Error(`PDF worker exited ${c}`)))); // no-op once settled
  });
}
