import type { FastifyInstance } from "fastify";
import { buildApp } from "@/app";
import type { Role } from "@/lib/auth/permissions";
import { SESSION_COOKIE, signSession } from "@/lib/auth/token";

export const TEST_SECRET = "test-auth-jwt-secret-at-least-32-bytes!";
process.env.AUTH_JWT_SECRET = TEST_SECRET;

/** buildApp without the Redis rate limiter. */
export function testApp(): Promise<FastifyInstance> {
  return buildApp({ rateLimit: false });
}

/** A real lt_session cookie (the JWT the backend issues at sign-in) for the given role. */
export async function sessionCookie(role: Role, id = `user-${role.toLowerCase()}`): Promise<string> {
  const token = await signSession({ id, role, email: `${id}@example.test` });
  return `${SESSION_COOKIE}=${token}`;
}
