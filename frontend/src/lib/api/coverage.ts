import { cookies } from "next/headers";
import { coveragePublic } from "@shared/flags";
import { ApiError, apiBaseUrl, apiGet, FACT_REVALIDATE } from "./server";

/**
 * The guard of every coverage page (Story 8.14): GET its view, or null for the page's notFound(). While COVERAGE_PUBLIC
 * is off the backend decides who may see it, so the visitor's session goes along and the answer is never cached.
 */
export async function coverageGet<T>(path: string): Promise<T | null> {
  try {
    if (coveragePublic()) return await apiGet<T>(path, { revalidate: FACT_REVALIDATE });
    const session = (await cookies()).getAll("lt_session").map((c) => `lt_session=${c.value}`).join("; ");
    if (!session) return null;
    const res = await fetch(`${apiBaseUrl()}${path}`, { cache: "no-store", headers: { accept: "application/json", cookie: session } });
    if (!res.ok) throw new ApiError(res.status, path);
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}
