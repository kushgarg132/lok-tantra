import { unstable_cache } from "next/cache";

/**
 * Server-side access to the backend API (server components). Story 6.4: the frontend has no
 * database or Redis access; every page reads through the backend.
 *
 * The base URL is API_BASE_URL (the backend as the Next server reaches it), falling back to
 * BACKEND_URL and then the local dev backend.
 */
export function apiBaseUrl(): string {
  return (process.env.API_BASE_URL ?? process.env.BACKEND_URL ?? "http://localhost:4000").replace(/\/+$/, "");
}

/**
 * Cache time of every page that shows Facts (CV-FR-20, Story 8.6): a hidden Fact leaves cached pages within 10 minutes.
 * 360 s here plus the CDN's 120 s twice (FACT_CACHE in next.config.mjs, Story 13.7): an expired data entry is served
 * once more while it refreshes, so the CDN can store one last stale render. 360 + 2 × 120 = 600 s.
 * Not a clamp inside apiGet: editorial pages may cache longer. A test fails if a Fact page sets more than 600.
 */
export const FACT_REVALIDATE = 360;

/** On every cached read, so app/internal/revalidate can drop them all after a hide or unhide (Story 13.10). */
export const API_CACHE_TAG = "api";

export class ApiError extends Error {
  constructor(readonly status: number, readonly path: string) {
    super(`GET ${path} answered ${status}`);
  }
}

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`${apiBaseUrl()}${path}`, { cache: "no-store", headers: { accept: "application/json" } });
  if (!res.ok) throw new ApiError(res.status, path);
  return (await res.json()) as T;
}

/**
 * GET a public backend endpoint, cached in the Next data cache for `revalidate` seconds, so a
 * page view is not one backend call per request. Pages render on demand (dynamic), so
 * `next build` never calls the backend. Failures are not cached; they throw.
 */
export function apiGet<T>(path: string, { revalidate }: { revalidate: number }): Promise<T> {
  // The deploy commit is in the key: Vercel's data cache outlives deploys, and a view's shape can change.
  const build = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GIT_SHA ?? "";
  return unstable_cache(() => fetchJson<T>(path), ["api", build, path], { revalidate, tags: [API_CACHE_TAG, `api:${path}`] })();
}

/** apiGetOr with null, also when the backend takes over 3 seconds: for a page that is still useful without this data. */
export const apiGetSoon = <T>(path: string, opts: { revalidate: number }): Promise<T | null> =>
  Promise.race([apiGetOr<T | null>(path, null, opts), new Promise<null>((done) => { setTimeout(() => done(null), 3000); })]);

/** apiGet that answers `fallback` (and logs) when the backend is unreachable or answers an error. */
export async function apiGetOr<T>(path: string, fallback: T, opts: { revalidate: number }): Promise<T> {
  try {
    return await apiGet<T>(path, opts);
  } catch (err) {
    console.error(`[api] ${err instanceof Error ? err.message : String(err)}`);
    return fallback;
  }
}
