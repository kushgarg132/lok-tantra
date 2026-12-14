import type { FastifyRequest } from "fastify";
import { decode } from "next-auth/jwt";
import type { Role } from "@/lib/auth/permissions";

export type SessionUser = { id: string; role: Role; email?: string };

// TEMP until Story 6.3: the session is NextAuth's JWT cookie, forwarded by the Next rewrite.
// 6.3 replaces only the inside of getSessionUser with the backend's own lt_session token.
export const SESSION_COOKIES = ["__Secure-next-auth.session-token", "next-auth.session-token"];

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

/** The signed-in user, or null for a missing, expired or tampered session. Never throws. */
export async function getSessionUser(req: FastifyRequest): Promise<SessionUser | null> {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) return null;
  const token = SESSION_COOKIES.map((name) => readCookie(req.headers.cookie, name)).find(Boolean);
  if (!token) return null;
  try {
    const jwt = await decode({ token, secret });
    if (!jwt || typeof jwt.id !== "string") return null;
    return { id: jwt.id, role: ((jwt.role as Role | undefined) ?? "USER"), email: jwt.email ?? undefined };
  } catch {
    return null;
  }
}
