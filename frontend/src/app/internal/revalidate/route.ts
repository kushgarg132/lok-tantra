import { createHash, timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";
import { API_CACHE_TAG } from "@/lib/api/server";

// Story 13.10: the backend calls this after a Suppression is written or lifted, so cached Facts clear at once. It drops
// every apiGet entry (hides are rare); the TTLs stay as the fallback. Not under /api: that prefix belongs to the backend.

const digest = (v: string) => createHash("sha256").update(v).digest();

export async function POST(req: Request): Promise<Response> {
  const secret = process.env.REVALIDATE_SECRET;
  // Digests: equal length for timingSafeEqual, so the secret's length does not leak either.
  if (!secret || !timingSafeEqual(digest(req.headers.get("x-revalidate-secret") ?? ""), digest(secret))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if ((await req.text()) !== "") return Response.json({ error: "No body expected" }, { status: 400 });
  revalidateTag(API_CACHE_TAG, { expire: 0 }); // expire 0: the next request must not be served the old entry
  return Response.json({ revalidated: true });
}
