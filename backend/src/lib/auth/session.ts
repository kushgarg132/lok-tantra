import type { FastifyRequest } from "fastify";
import type { Role } from "@/lib/auth/permissions";
import { SESSION_COOKIE, sessionKey, verifySession } from "@/lib/auth/token";

export type SessionUser = { id: string; role: Role; email?: string };

function safeDecode(value: string): string | undefined {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

/** Every non-empty value of the session cookie, in header order (duplicates are possible). */
export function sessionTokenCandidates(header: string | undefined): string[] {
  if (!header) return [];
  const out: string[] = [];
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i <= 0 || part.slice(0, i).trim() !== SESSION_COOKIE) continue;
    const value = safeDecode(part.slice(i + 1).trim());
    if (value) out.push(value);
  }
  return out;
}

let warnedNoSecret = false;

/** The signed-in user from the lt_session cookie, or null for a missing, expired or tampered one. Never throws. */
export async function getSessionUser(req: FastifyRequest): Promise<SessionUser | null> {
  const key = sessionKey();
  if (!key) {
    if (!warnedNoSecret) {
      warnedNoSecret = true;
      req.log.warn("AUTH_JWT_SECRET is unset or shorter than 32 bytes: every session is treated as signed out");
    }
    return null;
  }
  for (const token of sessionTokenCandidates(req.headers.cookie)) {
    const claims = await verifySession(token, key);
    if (claims) return { id: claims.sub, role: claims.role, email: claims.email || undefined };
  }
  return null;
}
