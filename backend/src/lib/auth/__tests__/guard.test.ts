import { describe, it, expect, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { encode } from "next-auth/jwt";
import { sessionCookie, testApp, TEST_SECRET } from "@/routes/__tests__/helpers";
import { requireRole } from "@/lib/auth/guard";

let app: FastifyInstance | undefined;
afterEach(async () => { await app?.close(); app = undefined; });

async function guarded() {
  app = await testApp();
  app.get("/api/x/admin", { onRequest: requireRole("ADMIN") }, async (req) => ({ user: req.user }));
  app.get("/api/x/mod", { onRequest: requireRole("MODERATOR", "ADMIN") }, async (req) => ({ role: req.user?.role }));
  return app;
}
const call = async (url: string, cookie?: string) => (await guarded()).inject({ url, headers: cookie ? { cookie } : {} });

describe("requireRole", () => {
  it("401 without a session", async () => {
    const res = await call("/api/x/admin");
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "Authentication required." });
  });

  it("401 for a tampered or foreign-secret token", async () => {
    const forged = await encode({ token: { id: "u", role: "ADMIN" }, secret: "another-secret" });
    expect((await call("/api/x/admin", `next-auth.session-token=${forged}`)).statusCode).toBe(401);
    expect((await call("/api/x/admin", "next-auth.session-token=not-a-jwe")).statusCode).toBe(401);
  });

  it("401 for an expired token", async () => {
    const expired = await encode({ token: { id: "u", role: "ADMIN" }, secret: TEST_SECRET, maxAge: -60 });
    expect((await call("/api/x/admin", `next-auth.session-token=${expired}`)).statusCode).toBe(401);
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

  it("reads the Secure cookie name used over HTTPS", async () => {
    const token = (await sessionCookie("ADMIN")).split("=")[1];
    expect((await call("/api/x/admin", `__Secure-next-auth.session-token=${token}`)).statusCode).toBe(200);
  });

  it("401, not 500, for a cookie with malformed %-encoding", async () => {
    const res = await call("/api/x/admin", "next-auth.session-token=%E0%A4%A");
    expect(res.statusCode).toBe(401);
  });

  it("reassembles NextAuth's chunked session cookie (.0, .1, ...)", async () => {
    const token = (await sessionCookie("ADMIN")).split("=")[1];
    const cut = Math.floor(token.length / 2);
    const res = await call("/api/x/admin", `next-auth.session-token.1=${token.slice(cut)}; next-auth.session-token.0=${token.slice(0, cut)}`);
    expect(res.statusCode).toBe(200);
  });

  it("does not let a stale or empty first cookie hide a valid one", async () => {
    const valid = await sessionCookie("ADMIN");
    expect((await call("/api/x/admin", `__Secure-next-auth.session-token=garbage; ${valid}`)).statusCode).toBe(200);
    expect((await call("/api/x/admin", `next-auth.session-token=; ${valid}`)).statusCode).toBe(200);
  });

  it("treats an unknown role claim as USER", async () => {
    const odd = await encode({ token: { id: "u", role: "admin" }, secret: TEST_SECRET });
    const res = await call("/api/x/mod", `next-auth.session-token=${odd}`);
    expect(res.statusCode).toBe(403);
  });
});
