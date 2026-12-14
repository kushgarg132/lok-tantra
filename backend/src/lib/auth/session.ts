import type { FastifyRequest } from "fastify";
import { decode } from "next-auth/jwt";
import type { Role } from "@/lib/auth/permissions";

export type SessionUser = { id: string; role: Role; email?: string };

// TEMP until Story 6.3: the session is NextAuth's JWT cookie, forwarded by the Next rewrite.
// 6.3 replaces only the inside of getSessionUser with the backend's own lt_session token.
export const SESSION_COOKIES = ["__Secure-next-auth.session-token", "next-auth.session-token"];

const ROLES: readonly Role[] = ["USER", "RESEARCHER", "MODERATOR", "ADMIN"];

function safeDecode(value: string): string | undefined {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

/** Every cookie as [name, value], in header order; values that are not valid %-encoding are dropped. */
function parseCookies(header: string | undefined): Array<[string, string]> {
  if (!header) return [];
  const out: Array<[string, string]> = [];
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const value = safeDecode(part.slice(i + 1).trim());
    if (value) out.push([part.slice(0, i).trim(), value]);
  }
  return out;
}

/**
 * Token candidates in the order to try: each whole cookie of a session name, then the
 * NextAuth chunks (`<name>.0`, `<name>.1`, ...) joined in index order, as NextAuth's
 * SessionStore writes a token over ~4 KB.
 */
export function sessionTokenCandidates(header: string | undefined): string[] {
  const cookies = parseCookies(header);
  const candidates: string[] = [];
  for (const name of SESSION_COOKIES) {
    for (const [n, v] of cookies) if (n === name) candidates.push(v);
    const chunks = cookies
      .map(([n, v]) => {
        const m = n.startsWith(`${name}.`) ? /^\d+$/.exec(n.slice(name.length + 1)) : null;
        return m ? { i: Number(m[0]), v } : null;
      })
      .filter((c): c is { i: number; v: string } => c !== null)
      .sort((a, b) => a.i - b.i);
    if (chunks.length) candidates.push(chunks.map((c) => c.v).join(""));
  }
  return candidates;
}

let warnedNoSecret = false;

/** The signed-in user, or null for a missing, expired or tampered session. Never throws. */
export async function getSessionUser(req: FastifyRequest): Promise<SessionUser | null> {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) {
    if (!warnedNoSecret) {
      warnedNoSecret = true;
      req.log.warn("NEXTAUTH_SECRET is not set: every session is treated as signed out");
    }
    return null;
  }
  for (const token of sessionTokenCandidates(req.headers.cookie)) {
    try {
      const jwt = await decode({ token, secret });
      if (!jwt || typeof jwt.id !== "string") continue;
      const role = ROLES.includes(jwt.role as Role) ? (jwt.role as Role) : "USER";
      return { id: jwt.id, role, email: typeof jwt.email === "string" ? jwt.email : undefined };
    } catch {
      // try the next candidate
    }
  }
  return null;
}
