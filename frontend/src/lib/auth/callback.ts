/**
 * The path to go to after sign-in: only a same-origin path, so ?callbackUrl= cannot send the
 * user to another site. Resolved with the URL parser, which also strips tab/newline tricks
 * like "/\t/evil.com" (→ //evil.com) and backslashes, the way the browser and router would.
 */
export function safeCallback(raw: string | null | undefined, origin: string): string {
  if (!raw) return "/";
  try {
    const url = new URL(raw, origin);
    if (url.origin !== new URL(origin).origin) return "/";
    // "/.//evil.com" has our origin, but its path alone, "//evil.com", is another site.
    if (url.pathname.startsWith("//")) return "/";
    return `${url.pathname}${url.search}${url.hash}` || "/";
  } catch {
    return "/";
  }
}

/** Where a sign-in ends: an explicit callbackUrl, else the console for an admin, else the page they came from. */
export function afterSignIn({ role, callbackUrl, from, origin }: {
  role?: string; callbackUrl: string | null; from: string | null; origin: string;
}): string {
  if (callbackUrl) return safeCallback(callbackUrl, origin);
  if (role === "ADMIN") return "/admin";
  const back = safeCallback(from, origin);
  return /^\/auth\/signin(?![^/?#])/.test(back) ? "/" : back;
}
