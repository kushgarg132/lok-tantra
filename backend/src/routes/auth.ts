import { z } from "zod";
import bcrypt from "bcryptjs";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { FastifyReply, FastifyRequest } from "fastify";
import { prisma } from "@/lib/db";
import { auditEvent } from "@/lib/audit/service";
import { normalizeEmail, sanitizeName, checkPasswordStrength } from "@/lib/security/sanitizer";
import { lenientJson, INVALID_JSON } from "@/lib/http/lenient-json";
import { getSessionUser } from "@/lib/auth/session";
import { clearedSessionSetCookie, sessionKey, sessionSetCookie, signSession } from "@/lib/auth/token";
import { verifyGoogleIdToken } from "@/lib/auth/google";
import type { AuthUser } from "@/types/auth";

const USER_SELECT = { id: true, email: true, name: true, image: true, role: true } as const;

// Compared against when the email is unknown, so a login takes as long either way.
const DUMMY_HASH = bcrypt.hashSync("loktantra-no-such-user", 12);

const RegisterBody = z.object({
  name:     z.string().max(200).optional(),
  email:    z.string().max(320).optional(),
  password: z.string().max(200).optional(),
});
const LoginBody = z.object({
  email:    z.string().min(1).max(320),
  password: z.string().min(1).max(200),
});
const GoogleBody = z.object({ credential: z.string().min(1).max(8192) });

const NOT_CONFIGURED = { error: "Sign-in is not configured." };

async function startSession(reply: FastifyReply, user: AuthUser): Promise<void> {
  reply.header("set-cookie", sessionSetCookie(await signSession(user)));
}

/** Parses a lenient JSON body with a Zod schema; null after sending the 400. */
function parseBody<T extends z.ZodTypeAny>(req: FastifyRequest, reply: FastifyReply, schema: T, error: string): z.infer<T> | null {
  const parsed = req.body === INVALID_JSON ? null : schema.safeParse(req.body ?? {});
  if (!parsed?.success) {
    reply.code(400).send(parsed ? { error, details: parsed.error.flatten() } : { error });
    return null;
  }
  return parsed.data;
}

/** Registered with prefix "/api/auth". login, register and google are in the `auth` rate-limit class (15/min). */
export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  // Bodies are read like the old Next routes' req.json(): any content type, own 400 messages.
  lenientJson(app);

  app.post("/register", async (req, reply) => {
    if (!sessionKey()) return reply.code(503).send(NOT_CONFIGURED);
    const body = parseBody(req, reply, RegisterBody, "Invalid request body.");
    if (!body) return reply;

    const email    = normalizeEmail(body.email ?? "");
    const name     = sanitizeName(body.name ?? "");
    const password = body.password ?? "";
    if (!email) return reply.code(400).send({ error: "Valid email required." });

    const strength = checkPasswordStrength(password);
    if (!strength.valid) return reply.code(400).send({ error: strength.feedback });

    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) {
      await auditEvent({ action: "auth.register_duplicate", ipAddress: req.ip, result: "blocked", reason: "Email already registered" });
      // Same message as before, and no session, so the response does not reveal the account.
      return { message: "If this email is available, your account has been created." };
    }

    const user = await prisma.user.create({
      data:   { name: name || null, email, password: await bcrypt.hash(password, 12) },
      select: USER_SELECT,
    });
    await auditEvent({ action: "auth.register", userId: user.id, resource: "User", resourceId: user.id, ipAddress: req.ip, result: "success" });

    await startSession(reply, user as AuthUser);
    return reply.code(201).send({ message: "Account created. You are signed in.", user });
  });

  app.post("/login", async (req, reply) => {
    if (!sessionKey()) return reply.code(503).send(NOT_CONFIGURED);
    const body = parseBody(req, reply, LoginBody, "Email and password are required.");
    if (!body) return reply;

    const email = normalizeEmail(body.email);
    const user = email
      ? await prisma.user.findUnique({ where: { email }, select: { ...USER_SELECT, password: true } })
      : null;
    const valid = await bcrypt.compare(body.password, user?.password ?? DUMMY_HASH);
    if (!user?.password || !valid) {
      await auditEvent({ action: "auth.signin_failed", userId: user?.id, resource: "User", ipAddress: req.ip, result: "failure", reason: "Invalid email or password" });
      return reply.code(401).send({ error: "Invalid email or password." });
    }

    const { password: _hash, ...safe } = user;
    await auditEvent({ action: "auth.signin", userId: safe.id, resource: "User", resourceId: safe.id, ipAddress: req.ip, result: "success" });
    await startSession(reply, safe as AuthUser);
    return { user: safe };
  });

  app.post("/google", async (req, reply) => {
    if (!sessionKey() || !process.env.GOOGLE_CLIENT_ID) return reply.code(503).send(NOT_CONFIGURED);
    const body = parseBody(req, reply, GoogleBody, "Google credential is required.");
    if (!body) return reply;

    const identity = await verifyGoogleIdToken(body.credential);
    if (!identity) {
      await auditEvent({ action: "auth.signin_failed", resource: "User", ipAddress: req.ip, result: "failure", reason: "Invalid Google token" });
      return reply.code(401).send({ error: "Google sign-in failed." });
    }

    // Linked account first, then the verified email (links an existing password account), else a new user.
    const account = await prisma.account.findUnique({
      where:  { provider_providerAccountId: { provider: "google", providerAccountId: identity.sub } },
      select: { user: { select: USER_SELECT } },
    });
    let user = account?.user ?? null;
    let isNew = false;
    if (!user) {
      user = await prisma.user.findUnique({ where: { email: identity.email }, select: USER_SELECT });
      if (!user) {
        isNew = true;
        user = await prisma.user.create({
          data:   { email: identity.email, name: identity.name ?? null, image: identity.picture ?? null, emailVerified: new Date() },
          select: USER_SELECT,
        });
      }
      await prisma.account.create({
        data: { userId: user.id, type: "oauth", provider: "google", providerAccountId: identity.sub },
      });
    }

    await auditEvent({ action: isNew ? "auth.register" : "auth.signin", userId: user.id, resource: "User", resourceId: user.id, ipAddress: req.ip, result: "success", reason: "google" });
    await startSession(reply, user as AuthUser);
    return { user };
  });

  app.post("/logout", async (req, reply) => {
    const session = await getSessionUser(req);
    if (session) await auditEvent({ action: "auth.signout", userId: session.id, resource: "User", ipAddress: req.ip, result: "success" });
    reply.header("set-cookie", clearedSessionSetCookie());
    return { ok: true };
  });

  app.get("/me", async (req, reply) => {
    const session = await getSessionUser(req);
    if (!session) return { user: null };
    const user = await prisma.user.findUnique({ where: { id: session.id }, select: USER_SELECT });
    // A deleted user's cookie is cleared.
    if (!user) reply.header("set-cookie", clearedSessionSetCookie());
    return { user };
  });
};
