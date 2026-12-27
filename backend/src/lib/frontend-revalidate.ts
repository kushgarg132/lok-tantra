import { createLogger } from "@/lib/observability/logger";

const log = createLogger("frontend-revalidate");

/**
 * Story 13.10: clears the frontend's cached Facts after a hide or unhide (app/internal/revalidate). Never throws; does
 * nothing until both env vars are set. On failure the cache TTLs still clear the pages within 10 minutes.
 */
export async function revalidateFrontend(): Promise<void> {
  const url = process.env.REVALIDATE_URL;
  const secret = process.env.REVALIDATE_SECRET;
  if (!url || !secret) return;
  try {
    // redirect "error": the secret header is not carried to another address.
    const res = await fetch(url, { method: "POST", headers: { "x-revalidate-secret": secret }, redirect: "error", signal: AbortSignal.timeout(3000) });
    if (!res.ok) log.error("frontend revalidate failed", { status: res.status });
  } catch (e) {
    log.error("frontend revalidate failed", { error: (e as Error).name });
  }
}
