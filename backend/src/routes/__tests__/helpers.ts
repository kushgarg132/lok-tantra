import { encode } from "next-auth/jwt";
import type { FastifyInstance } from "fastify";
import { buildApp } from "@/app";
import type { Role } from "@/lib/auth/permissions";

export const TEST_SECRET = "test-nextauth-secret";
process.env.NEXTAUTH_SECRET = TEST_SECRET;

/** buildApp without the Redis rate limiter. */
export function testApp(): Promise<FastifyInstance> {
  return buildApp({ rateLimit: false });
}

/** A real NextAuth session cookie (the same JWE the frontend sets) for the given role. */
export async function sessionCookie(role: Role, id = `user-${role.toLowerCase()}`): Promise<string> {
  const token = await encode({ token: { id, role, email: `${id}@example.test` }, secret: TEST_SECRET });
  return `next-auth.session-token=${token}`;
}
