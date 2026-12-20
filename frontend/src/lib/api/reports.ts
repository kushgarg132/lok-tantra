import type { ReportStatus } from "@/types/reports";
import { apiBaseUrl } from "./server";

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/**
 * An error report's status by its private token (Story 13.5); null when the token is malformed or unknown.
 * Not cached: the status changes when a reviewer acts, and a cache key would hold the token.
 */
export async function loadReport(token: string): Promise<ReportStatus | null> {
  if (!TOKEN.test(token)) return null;
  const res = await fetch(`${apiBaseUrl()}/api/reports/${token}`, { cache: "no-store", headers: { accept: "application/json" } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET /api/reports answered ${res.status}`);
  return (await res.json()) as ReportStatus;
}
