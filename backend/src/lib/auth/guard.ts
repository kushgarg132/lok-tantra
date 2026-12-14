import type { FastifyReply, FastifyRequest, onRequestHookHandler } from "fastify";
import { hasRole, type Role } from "@/lib/auth/permissions";
import { getSessionUser, type SessionUser } from "@/lib/auth/session";

declare module "fastify" {
  interface FastifyRequest {
    /** Set by requireRole for the guarded routes. */
    user?: SessionUser;
  }
}

// Same messages as the old Next middleware.
const FORBIDDEN: Partial<Record<Role, string>> = {
  ADMIN:     "Admin access required.",
  MODERATOR: "Moderator access required.",
};

/**
 * onRequest hook: 401 without a valid session, 403 when the user's role is below the lowest
 * role listed (roles are ranked, so requireRole("MODERATOR") also lets ADMIN in).
 */
export function requireRole(...roles: [Role, ...Role[]]): onRequestHookHandler {
  return async function guard(req: FastifyRequest, reply: FastifyReply) {
    const user = await getSessionUser(req);
    if (!user) return reply.code(401).send({ error: "Authentication required." });
    if (!roles.some((role) => hasRole(user.role, role))) {
      return reply.code(403).send({ error: FORBIDDEN[roles[0]] ?? "Access denied." });
    }
    req.user = user;
  };
}
