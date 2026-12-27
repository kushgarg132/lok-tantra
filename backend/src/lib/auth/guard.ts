import type { FastifyReply, FastifyRequest, onRequestHookHandler } from "fastify";
import { hasRole, type Role } from "@/lib/auth/permissions";
import { getSessionUser, type SessionUser } from "@/lib/auth/session";
import { coveragePublic } from "@shared/flags";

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

/** The user's current role, or null when the user no longer exists. */
export type RoleLookup = (user: SessionUser) => Promise<Role | null>;

const dbRole: RoleLookup = async (user) => {
  const { prisma } = await import("@/lib/db");
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { role: true } });
  return (row?.role as Role | undefined) ?? null;
};

let lookupRole: RoleLookup = dbRole;

/** Test hook: replaces the DB role lookup (null restores it). */
export function setRoleLookup(fn: RoleLookup | null): void {
  lookupRole = fn ?? dbRole;
}

/**
 * onRequest hook: 401 without a valid session or for a deleted user, 403 when the user's
 * current role (read from the DB, not the token, so a demotion applies at once) is below the
 * lowest role listed. Roles are ranked, so requireRole("MODERATOR") also lets ADMIN in.
 */
export function requireRole(...roles: [Role, ...Role[]]): onRequestHookHandler {
  return async function guard(req: FastifyRequest, reply: FastifyReply) {
    const session = await getSessionUser(req);
    if (!session) return reply.code(401).send({ error: "Authentication required." });
    const role = await lookupRole(session);
    if (!role) return reply.code(401).send({ error: "Authentication required." });
    if (!roles.some((r) => hasRole(role, r))) {
      return reply.code(403).send({ error: FORBIDDEN[roles[0]] ?? "Access denied." });
    }
    req.user = { ...session, role };
  };
}

/** May this caller see coverage Facts: everyone once COVERAGE_PUBLIC is on, until then an ADMIN only. */
export async function canSeeCoverage(req: FastifyRequest): Promise<boolean> {
  if (coveragePublic()) return true;
  const session = await getSessionUser(req);
  const role = session && (await lookupRole(session));
  return !!role && hasRole(role, "ADMIN");
}

/**
 * May this caller see affidavit data (declared assets and cases) in an answer that is public otherwise (Story 10.10). While
 * COVERAGE_PUBLIC is off the answer depends on who asks, so no cache may keep it.
 */
export async function canSeeAffidavits(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  if (!coveragePublic()) reply.header("cache-control", "private, no-store");
  return canSeeCoverage(req);
}

/**
 * onRequest hook of the coverage surfaces (Story 8.14): while COVERAGE_PUBLIC is off they answer 404 to everyone but an
 * ADMIN (404, not 403: the page does not exist for them yet), and nothing may index or cache the answer.
 */
export async function requireCoveragePublic(req: FastifyRequest, reply: FastifyReply) {
  if (coveragePublic()) return;
  reply.header("x-robots-tag", "noindex").header("cache-control", "private, no-store");
  if (!(await canSeeCoverage(req))) return reply.code(404).send({ error: "Not found" });
}
