import { describe, it, expect, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { buildApp } from "@/app";

let app: FastifyInstance | undefined;
afterEach(async () => { await app?.close(); app = undefined; });

/** buildApp plus a few throwaway routes that exercise the envelope and the limiter. */
async function appWithProbes(rateLimit: boolean | "memory") {
  app = await buildApp({ rateLimit });
  app.get("/api/assistant/probe", async (req) => ({ ip: req.ip }));
  app.get("/api/ip", async (req) => ({ ip: req.ip }));
  app.post("/api/body", { schema: { body: z.object({ name: z.string() }) } }, async () => ({ ok: true }));
  app.get("/api/teapot", async () => { throw Object.assign(new Error("I'm a teapot"), { statusCode: 418 }); });
  app.get("/api/boom", async () => { throw new Error("secret driver detail"); });
  app.get("/api/q", { schema: { querystring: z.object({ date: z.string() }) } }, async (req) => req.query);
  return app;
}

describe("error envelope", () => {
  it("keeps Fastify's own 4xx (bad JSON) instead of a 500", async () => {
    const a = await appWithProbes(false);
    const res = await a.inject({ method: "POST", url: "/api/body", headers: { "content-type": "application/json" }, payload: "{" });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toHaveProperty("error");
  });

  it("passes a thrown 4xx through", async () => {
    const a = await appWithProbes(false);
    expect((await a.inject("/api/teapot")).statusCode).toBe(418);
  });

  it("hides internals behind a 500", async () => {
    const a = await appWithProbes(false);
    const res = await a.inject("/api/boom");
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });

  it("labels body validation errors as such", async () => {
    const a = await appWithProbes(false);
    const res = await a.inject({ method: "POST", url: "/api/body", payload: { name: 1 } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("Invalid request body");
  });

  it("wraps malformed URLs in the envelope", async () => {
    const a = await appWithProbes(false);
    const res = await a.inject("/api/%");
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Bad request" });
  });

  it("keeps the last value of a repeated query key, like Object.fromEntries", async () => {
    const a = await appWithProbes(false);
    const res = await a.inject("/api/q?date=a&date=b");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ date: "b" });
  });
});

describe("client IP", () => {
  it("ignores a client-sent X-Forwarded-For when the peer is not a trusted proxy", async () => {
    const a = await appWithProbes(false);
    const res = await a.inject({ url: "/api/ip", remoteAddress: "203.0.113.7", headers: { "x-forwarded-for": "1.2.3.4" } });
    expect(res.json()).toEqual({ ip: "203.0.113.7" });
  });

  it("behind a trusted proxy, takes the address the proxy appended, not a spoofed left-most one", async () => {
    const a = await appWithProbes(false);
    const res = await a.inject({ url: "/api/ip", remoteAddress: "172.18.0.1", headers: { "x-forwarded-for": "1.2.3.4, 198.51.100.9" } });
    expect(res.json()).toEqual({ ip: "198.51.100.9" });
  });
});

describe("rate limiting (memory store, same classes and keys as Redis)", () => {
  it("applies the route class limit and the old 429 envelope", async () => {
    const a = await appWithProbes("memory");
    for (let i = 0; i < 10; i++) expect((await a.inject("/api/assistant/probe")).statusCode).toBe(200);
    const res = await a.inject("/api/assistant/probe");
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({ error: "Rate limit exceeded. Please slow down." });
    expect(res.headers["retry-after"]).toBeDefined();
  });

  it("counts each client IP separately, and a spoofed X-Forwarded-For does not reset it", async () => {
    const a = await appWithProbes("memory");
    const hit = (xff: string) => a.inject({ url: "/api/assistant/probe", remoteAddress: "203.0.113.7", headers: { "x-forwarded-for": xff } });
    for (let i = 0; i < 10; i++) await hit(`10.0.0.${i}`);
    expect((await hit("10.9.9.9")).statusCode).toBe(429);
    expect((await a.inject({ url: "/api/assistant/probe", remoteAddress: "203.0.113.8" })).statusCode).toBe(200);
  });

  it("classifies on the matched route, so a %-encoded path can't pick a looser class", async () => {
    const a = await appWithProbes("memory");
    const res = await a.inject("/%61pi/assistant/probe");
    expect(res.statusCode).toBe(200);
    expect(res.headers["x-ratelimit-limit"]).toBe("10");
  });

  it("limits the real sign-in route at the auth class (15/min)", async () => {
    const a = await appWithProbes("memory");
    const login = () => a.inject({ method: "POST", url: "/api/auth/login", headers: { "content-type": "application/json" }, payload: "{}" });
    for (let i = 0; i < 15; i++) expect((await login()).statusCode).not.toBe(429);
    const res = await login();
    expect(res.statusCode).toBe(429);
    expect(res.headers["x-ratelimit-limit"]).toBe("15");
  });

  it("rate-limits unknown routes too", async () => {
    const a = await appWithProbes("memory");
    const res = await a.inject("/api/does-not-exist");
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "Not found" });
    expect(res.headers["x-ratelimit-limit"]).toBe("200");
  });
});
