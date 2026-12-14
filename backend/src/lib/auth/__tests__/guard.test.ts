import { describe, it, expect, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { SignJWT, base64url } from "jose";
import { sessionCookie, testApp, TEST_SECRET } from "@/routes/__tests__/helpers";
import { requireRole, setRoleLookup } from "@/lib/auth/guard";

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close(); app = undefined;
  setRoleLookup(async (user) => user.role); // the helpers' default
});

async function guarded() {
  app = await testApp();
  app.get("/api/x/admin", { onRequest: requireRole("ADMIN") }, async (req) => ({ user: req.user }));
  app.get("/api/x/mod", { onRequest: requireRole("MODERATOR", "ADMIN") }, async (req) => ({ role: req.user?.role }));
  return app;
}
const call = async (url: string, cookie?: string) => (await guarded()).inject({ url, headers: cookie ? { cookie } : {} });

const key = (secret = TEST_SECRET) => new TextEncoder().encode(secret);
const jwt = (claims: Record<string, unknown>, opts: { secret?: string; exp?: string | number } = {}) =>
  new SignJWT(claims).setProtectedHeader({ alg: "HS256" }).setSubject("u1").setIssuedAt()
    .setExpirationTime(opts.exp ?? "1h").sign(key(opts.secret));

describe("requireRole on lt_session", () => {
  it("401 without a session", async () => {
    const res = await call("/api/x/admin");
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "Authentication required." });
  });

  it("401 for a token signed with another secret, or garbage", async () => {
    const forged = await jwt({ role: "ADMIN" }, { secret: "another-secret-that-is-also-32-bytes-long" });
    expect((await call("/api/x/admin", `lt_session=${forged}`)).statusCode).toBe(401);
    expect((await call("/api/x/admin", "lt_session=not-a-jwt")).statusCode).toBe(401);
  });

  it("401 for a tampered payload (role raised after signing)", async () => {
    const [h, , s] = (await jwt({ role: "USER" })).split(".");
    const payload = base64url.encode(JSON.stringify({ sub: "u1", role: "ADMIN", exp: Math.floor(Date.now() / 1000) + 3600 }));
    expect((await call("/api/x/admin", `lt_session=${h}.${payload}.${s}`)).statusCode).toBe(401);
  });

  it("401 for an unsigned alg:none token", async () => {
    const enc = (o: object) => base64url.encode(JSON.stringify(o));
    const none = `${enc({ alg: "none", typ: "JWT" })}.${enc({ sub: "u1", role: "ADMIN", exp: Math.floor(Date.now() / 1000) + 3600 })}.`;
    expect((await call("/api/x/admin", `lt_session=${none}`)).statusCode).toBe(401);
  });

  it("401 for an expired token", async () => {
    const expired = await jwt({ role: "ADMIN" }, { exp: Math.floor(Date.now() / 1000) - 60 });
    expect((await call("/api/x/admin", `lt_session=${expired}`)).statusCode).toBe(401);
  });

  it("403 with the old middleware's messages for a lower role", async () => {
    const admin = await call("/api/x/admin", await sessionCookie("MODERATOR"));
    expect(admin.statusCode).toBe(403);
    expect(admin.json()).toEqual({ error: "Admin access required." });
    const mod = await call("/api/x/mod", await sessionCookie("USER"));
    expect(mod.statusCode).toBe(403);
    expect(mod.json()).toEqual({ error: "Moderator access required." });
  });

  it("lets the role and higher roles in, and sets req.user", async () => {
    const res = await call("/api/x/admin", await sessionCookie("ADMIN", "a1"));
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ id: "a1", role: "ADMIN" });
    expect((await call("/api/x/mod", await sessionCookie("ADMIN"))).json()).toEqual({ role: "ADMIN" });
  });

  it("401, not 500, for a cookie with malformed %-encoding", async () => {
    expect((await call("/api/x/admin", "lt_session=%E0%A4%A")).statusCode).toBe(401);
  });

  it("does not let a stale or empty first cookie hide a valid one", async () => {
    const valid = await sessionCookie("ADMIN");
    expect((await call("/api/x/admin", `lt_session=garbage; ${valid}`)).statusCode).toBe(200);
    expect((await call("/api/x/admin", `lt_session=; ${valid}`)).statusCode).toBe(200);
  });

  it("treats an unknown role claim as USER", async () => {
    const odd = await jwt({ role: "admin" });
    expect((await call("/api/x/mod", `lt_session=${odd}`)).statusCode).toBe(403);
  });

  it("ignores the old NextAuth cookie", async () => {
    const token = (await sessionCookie("ADMIN")).split("=")[1];
    expect((await call("/api/x/admin", `next-auth.session-token=${token}`)).statusCode).toBe(401);
  });

  it("uses the current DB role, not the token's: a demoted admin gets 403 at once", async () => {
    setRoleLookup(async () => "USER");
    const res = await call("/api/x/admin", await sessionCookie("ADMIN"));
    expect(res.statusCode).toBe(403);
  });

  it("a promoted user is let in before signing in again", async () => {
    setRoleLookup(async () => "ADMIN");
    const res = await call("/api/x/admin", await sessionCookie("USER", "u7"));
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ id: "u7", role: "ADMIN" });
  });

  it("401 for a deleted user's still-valid token", async () => {
    setRoleLookup(async () => null);
    expect((await call("/api/x/admin", await sessionCookie("ADMIN"))).statusCode).toBe(401);
  });

  it("401 for a token without exp", async () => {
    const noExp = await new SignJWT({ role: "ADMIN" }).setProtectedHeader({ alg: "HS256" }).setSubject("u1").sign(key());
    expect((await call("/api/x/admin", `lt_session=${noExp}`)).statusCode).toBe(401);
  });
});
