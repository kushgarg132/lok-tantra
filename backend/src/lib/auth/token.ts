import { SignJWT, jwtVerify } from "jose";
import type { Role } from "@/lib/auth/permissions";

export const SESSION_COOKIE = "lt_session";
export const SESSION_MAX_AGE_S = 30 * 24 * 60 * 60; // 30 days

const ROLES: readonly Role[] = ["USER", "RESEARCHER", "MODERATOR", "ADMIN"];
const MIN_SECRET_BYTES = 32;

export type SessionClaims = { sub: string; role: Role; email: string };

/** The HS256 key from AUTH_JWT_SECRET, or null when it is unset or shorter than 32 bytes. */
export function sessionKey(): Uint8Array | null {
  const secret = process.env.AUTH_JWT_SECRET ?? "";
  const key = new TextEncoder().encode(secret);
  return key.length >= MIN_SECRET_BYTES ? key : null;
}

/** A signed session JWT (HS256, 30 days) for the user. Throws when AUTH_JWT_SECRET is not usable. */
export async function signSession(user: { id: string; role: string; email: string }): Promise<string> {
  const key = sessionKey();
  if (!key) throw new Error("AUTH_JWT_SECRET is unset or shorter than 32 bytes");
  return new SignJWT({ role: user.role, email: user.email })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_S}s`)
    .sign(key);
}

/** The claims of a valid, unexpired HS256 session token, or null. An unknown role becomes USER. Never throws. */
export async function verifySession(token: string, key = sessionKey()): Promise<SessionClaims | null> {
  if (!key) return null;
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"], clockTolerance: 15, requiredClaims: ["exp", "sub"] });
    if (typeof payload.sub !== "string" || !payload.sub) return null;
    const role = ROLES.includes(payload.role as Role) ? (payload.role as Role) : "USER";
    return { sub: payload.sub, role, email: typeof payload.email === "string" ? payload.email : "" };
  } catch {
    return null;
  }
}

function cookieAttributes(maxAge: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}

/** Set-Cookie value for a session token: httpOnly, SameSite=Lax, Path=/, Secure in production. */
export function sessionSetCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; ${cookieAttributes(SESSION_MAX_AGE_S)}`;
}

/** Set-Cookie value that removes the session cookie. */
export function clearedSessionSetCookie(): string {
  return `${SESSION_COOKIE}=; ${cookieAttributes(0)}`;
}
