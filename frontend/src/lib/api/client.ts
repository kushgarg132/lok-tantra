/**
 * Browser-side access to the backend API: same-origin relative /api paths, which next.config
 * (development) and vercel.json (production) rewrite to the backend, so the session cookie flows
 * without CORS.
 */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path.startsWith("/api") ? path : `/api${path}`, { credentials: "same-origin", ...init });
  if (!res.ok) throw new Error(`${init?.method ?? "GET"} ${path} answered ${res.status}`);
  return (await res.json()) as T;
}
