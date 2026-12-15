/**
 * Browser-side access to the backend API: same-origin relative /api paths, which next.config
 * (development) and vercel.json (production) rewrite to the backend, so the session cookie flows
 * without CORS.
 */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly body: unknown = null) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path.startsWith("/api") ? path : `/api${path}`, { credentials: "same-origin", ...init });
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => null);
    throw new ApiError(`${init?.method ?? "GET"} ${path} answered ${res.status}`, res.status, body);
  }
  return (await res.json()) as T;
}
