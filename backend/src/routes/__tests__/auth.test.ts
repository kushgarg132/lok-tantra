import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { generateKeyPairSync, createSign } from "node:crypto";
import { SignJWT, base64url } from "jose";

const m = vi.hoisted(() => ({
  userFindUnique:    vi.fn(),
  userCreate:        vi.fn(),
  accountFindUnique: vi.fn(),
  accountCreate:     vi.fn(),
  userUpdate:        vi.fn(),
  transaction:       vi.fn(),
  auditEvent:        vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    user:    { findUnique: m.userFindUnique, create: m.userCreate, update: m.userUpdate },
    account: { findUnique: m.accountFindUnique, create: m.accountCreate },
    $transaction: m.transaction,
  },
}));
vi.mock("@/lib/audit/service", () => ({ auditEvent: m.auditEvent }));

import { testApp, sessionCookie, TEST_SECRET } from "./helpers";
import { googleClient } from "@/lib/auth/google";
import { generateKeyPairSync as genKeys } from "node:crypto";

const PASSWORD = "Correct-horse-9";
let hash: string;
let app: FastifyInstance;

const GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const KID = "test-kid";

/** An RS256 Google-style ID token signed with the test key (the client's cert fetch is stubbed below). */
function googleIdToken(claims: Record<string, unknown>): string {
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: object) => base64url.encode(JSON.stringify(o));
  const head = enc({ alg: "RS256", kid: KID, typ: "JWT" });
  const body = enc({
    iss: "https://accounts.google.com", aud: GOOGLE_CLIENT_ID, sub: "g-123", email: "new@example.test",
    email_verified: true, name: "New Person", iat: now, exp: now + 600, ...claims,
  });
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(privateKey);
  return `${head}.${body}.${base64url.encode(sig)}`;
}

const USER = { id: "u1", email: "a@example.test", name: "A", image: null, role: "USER" };

beforeAll(async () => {
  hash = await bcrypt.hash(PASSWORD, 4);
  vi.stubEnv("GOOGLE_CLIENT_ID", GOOGLE_CLIENT_ID);
  vi.spyOn(googleClient(), "getFederatedSignonCertsAsync").mockResolvedValue({
    certs: { [KID]: publicKey.export({ type: "spki", format: "pem" }) as string },
    format: "PEM",
  } as never);
  app = await testApp();
});
afterAll(async () => { await app.close(); vi.unstubAllEnvs(); });
beforeEach(() => {
  vi.clearAllMocks();
  m.accountCreate.mockResolvedValue({});
  m.userUpdate.mockResolvedValue({});
  m.transaction.mockImplementation(async (ops: unknown[]) => Promise.all(ops));
});

const post = (url: string, payload?: unknown, headers: Record<string, string> = {}) =>
  app.inject({ method: "POST", url, headers: { "content-type": "application/json", ...headers }, payload: payload === undefined ? undefined : JSON.stringify(payload) });

function sessionFrom(setCookie: string | string[] | undefined): string {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie ?? "";
  return raw.split(";")[0];
}

describe("POST /api/auth/login", () => {
  it("signs in with the right password and sets lt_session with the right flags", async () => {
    m.userFindUnique.mockResolvedValue({ ...USER, password: hash });
    const res = await post("/api/auth/login", { email: " A@Example.test ", password: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ user: USER });
    expect(m.userFindUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { email: "a@example.test" } }));

    const cookie = res.headers["set-cookie"] as string;
    expect(cookie).toMatch(/^lt_session=[\w-]+\.[\w-]+\.[\w-]+; /);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain(`Max-Age=${30 * 24 * 60 * 60}`);
    expect(cookie).not.toContain("Secure"); // not production

    m.userFindUnique.mockResolvedValue(USER);
    const me = await app.inject({ url: "/api/auth/me", headers: { cookie: sessionFrom(cookie) } });
    expect(me.json()).toEqual({ user: USER });
  });

  it("the token carries sub, role and email and expires in 30 days", async () => {
    m.userFindUnique.mockResolvedValue({ ...USER, role: "ADMIN", password: hash });
    const res = await post("/api/auth/login", { email: USER.email, password: PASSWORD });
    const token = sessionFrom(res.headers["set-cookie"]).split("=")[1];
    const [head, payload] = token.split(".").slice(0, 2).map((p) => JSON.parse(new TextDecoder().decode(base64url.decode(p))));
    expect(head.alg).toBe("HS256");
    expect(payload).toMatchObject({ sub: "u1", role: "ADMIN", email: USER.email });
    expect(payload.exp - payload.iat).toBe(30 * 24 * 60 * 60);
  });

  it("sets Secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    m.userFindUnique.mockResolvedValue({ ...USER, password: hash });
    const res = await post("/api/auth/login", { email: USER.email, password: PASSWORD });
    vi.stubEnv("NODE_ENV", "test");
    expect(res.headers["set-cookie"]).toContain("; Secure");
  });

  it.each([
    ["a wrong password", { ...USER, password: "" }, "wrong-password"],
    ["an unknown email", null, PASSWORD],
    ["an OAuth-only user (no password)", { ...USER, password: null }, PASSWORD],
  ])("401 for %s, with no cookie", async (_n, user, password) => {
    m.userFindUnique.mockResolvedValue(user && user.password === "" ? { ...user, password: hash } : user);
    const res = await post("/api/auth/login", { email: USER.email, password });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "Invalid email or password." });
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "auth.signin_failed", result: "failure" }));
  });

  it.each([[{}], [{ email: "a@x.test" }], ["{bad"]])("400 for a missing field or bad JSON (%j)", async (body) => {
    const res = typeof body === "string"
      ? await app.inject({ method: "POST", url: "/api/auth/login", headers: { "content-type": "application/json" }, payload: body })
      : await post("/api/auth/login", body);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "Email and password are required." });
  });

  it("503 when AUTH_JWT_SECRET is not usable", async () => {
    vi.stubEnv("AUTH_JWT_SECRET", "short");
    const res = await post("/api/auth/login", { email: USER.email, password: PASSWORD });
    vi.stubEnv("AUTH_JWT_SECRET", TEST_SECRET);
    expect(res.statusCode).toBe(503);
  });
});

describe("POST /api/auth/register", () => {
  it("creates the user with a bcrypt hash, answers 201 and signs in", async () => {
    m.userFindUnique.mockResolvedValue(null);
    m.userCreate.mockImplementation(async ({ data }) => ({ ...USER, email: data.email, name: data.name }));
    const res = await post("/api/auth/register", { name: "<b>A</b>", email: "A@Example.test", password: PASSWORD });
    expect(res.statusCode).toBe(201);
    expect(res.json().user).toMatchObject({ email: "a@example.test", name: "A" });
    const data = m.userCreate.mock.calls[0][0].data;
    expect(await bcrypt.compare(PASSWORD, data.password)).toBe(true);
    expect(data.password).toMatch(/^\$2[ab]\$12\$/);
    expect(res.headers["set-cookie"]).toMatch(/^lt_session=/);
  });

  it("an existing email gets the same generic 200 and no session (no enumeration)", async () => {
    m.userFindUnique.mockResolvedValue({ id: "u1" });
    const res = await post("/api/auth/register", { email: USER.email, password: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ message: "If this email is available, your account has been created." });
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(m.userCreate).not.toHaveBeenCalled();
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "auth.register_duplicate" }));
  });

  it("a concurrent register that took the email first (P2002) gets the generic 200, not a 500", async () => {
    m.userFindUnique.mockResolvedValue(null);
    m.userCreate.mockRejectedValue(Object.assign(new Error("Unique constraint"), { code: "P2002" }));
    const res = await post("/api/auth/register", { email: "race@example.test", password: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ message: "If this email is available, your account has been created." });
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it.each([
    [{ email: "a@x.test", password: "Aa1-" + "x".repeat(69) }, "Password must be at most 72 bytes."],
    [{ email: "a@x.test", password: "Aa1-" + "é".repeat(35) }, "Password must be at most 72 bytes."],
    [{ email: "not-an-email", password: PASSWORD }, "Valid email required."],
    [{ email: "a@x.test", password: "short" }, "Password must be at least 8 characters."],
    [{ email: "a@x.test", password: "alllowercase" }, "Mix uppercase letters, numbers, and symbols."],
    [{ email: 42 }, "Invalid request body."],
  ])("400 with the old messages for %j", async (body, error) => {
    const res = await post("/api/auth/register", body);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error });
    expect(m.userCreate).not.toHaveBeenCalled();
  });
});

describe("POST /api/auth/google", () => {
  it("creates a user for a new verified Google identity, links the account and signs in", async () => {
    m.accountFindUnique.mockResolvedValue(null);
    m.userFindUnique.mockResolvedValue(null);
    m.userCreate.mockImplementation(async ({ data }) => ({ id: "g-user", email: data.email, name: data.name, image: null, role: "USER" }));
    const res = await post("/api/auth/google", { credential: googleIdToken({}) });
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ id: "g-user", email: "new@example.test" });
    expect(m.userCreate.mock.calls[0][0].data).toMatchObject({
      email: "new@example.test", name: "New Person", emailVerified: expect.any(Date),
      accounts: { create: { type: "oauth", provider: "google", providerAccountId: "g-123" } },
    });
    expect(res.headers["set-cookie"]).toMatch(/^lt_session=/);
  });

  it("links an existing user by verified email, removes its password and marks the email verified", async () => {
    m.accountFindUnique.mockResolvedValue(null);
    m.userFindUnique.mockResolvedValue({ ...USER, password: hash, emailVerified: null });
    const res = await post("/api/auth/google", { credential: googleIdToken({ email: USER.email }) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ user: USER });
    expect(m.userCreate).not.toHaveBeenCalled();
    expect(m.userUpdate).toHaveBeenCalledWith({ where: { id: "u1" }, data: { password: null, emailVerified: expect.any(Date) } });
    expect(m.accountCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: "u1", providerAccountId: "g-123" }) });
    expect(m.transaction).toHaveBeenCalledTimes(1);
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "auth.account_linked", reason: "google; password removed" }));
  });

  it("stores the Google display name sanitized", async () => {
    m.accountFindUnique.mockResolvedValue(null);
    m.userFindUnique.mockResolvedValue(null);
    m.userCreate.mockImplementation(async ({ data }) => ({ ...USER, name: data.name }));
    await post("/api/auth/google", { credential: googleIdToken({ name: "<img src=x onerror=1>Eve" }) });
    expect(m.userCreate.mock.calls[0][0].data.name).toBe("Eve");
  });

  it("a concurrent sign-in that created the user first (P2002) is retried, not a 500", async () => {
    m.accountFindUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ user: USER });
    m.userFindUnique.mockResolvedValue(null);
    m.userCreate.mockRejectedValueOnce(Object.assign(new Error("Unique constraint"), { code: "P2002" }));
    const res = await post("/api/auth/google", { credential: googleIdToken({}) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ user: USER });
  });

  it("503, not a bad-token 401, when Google's certificates cannot be fetched", async () => {
    const spy = vi.spyOn(googleClient(), "getFederatedSignonCertsAsync").mockRejectedValueOnce(new Error("ETIMEDOUT"));
    const res = await post("/api/auth/google", { credential: googleIdToken({}) });
    expect(res.statusCode).toBe(503);
    expect(m.auditEvent).not.toHaveBeenCalledWith(expect.objectContaining({ action: "auth.signin_failed" }));
    expect(spy).toHaveBeenCalled();
  });

  it("uses an already linked account", async () => {
    m.accountFindUnique.mockResolvedValue({ user: USER });
    const res = await post("/api/auth/google", { credential: googleIdToken({}) });
    expect(res.json().user).toEqual(USER);
    expect(m.accountCreate).not.toHaveBeenCalled();
  });

  it.each([
    ["an audience mismatch", { aud: "someone-else.apps.googleusercontent.com" }],
    ["an unverified email", { email_verified: false }],
    ["an expired token", { iat: 1_600_000_000, exp: 1_600_000_600 }],
    ["a foreign issuer", { iss: "https://evil.example" }],
  ])("401 for %s, with no cookie", async (_n, claims) => {
    const res = await post("/api/auth/google", { credential: googleIdToken(claims) });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "Google sign-in failed." });
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(m.userCreate).not.toHaveBeenCalled();
  });

  it("401 for an RS256 token signed with another RSA key under the same kid", async () => {
    const { privateKey: otherKey } = genKeys("rsa", { modulusLength: 2048 });
    const now = Math.floor(Date.now() / 1000);
    const enc = (o: object) => base64url.encode(JSON.stringify(o));
    const head = enc({ alg: "RS256", kid: KID, typ: "JWT" });
    const body = enc({ iss: "https://accounts.google.com", aud: GOOGLE_CLIENT_ID, sub: "g-1", email: "x@y.z", email_verified: true, iat: now, exp: now + 600 });
    const { createSign: cs } = await import("node:crypto");
    const forged = `${head}.${body}.${base64url.encode(cs("RSA-SHA256").update(`${head}.${body}`).sign(otherKey))}`;
    expect((await post("/api/auth/google", { credential: forged })).statusCode).toBe(401);
  });

  it("401 for an HS256 token (algorithm confusion)", async () => {
    const other = await new SignJWT({ email: "x@y.z", email_verified: true }).setProtectedHeader({ alg: "HS256", kid: KID })
      .setAudience(GOOGLE_CLIENT_ID).setIssuer("https://accounts.google.com").setSubject("g").setExpirationTime("5m").sign(new TextEncoder().encode("k".repeat(32)));
    expect((await post("/api/auth/google", { credential: other })).statusCode).toBe(401);
  });

  it("400 without a credential, 503 without GOOGLE_CLIENT_ID", async () => {
    expect((await post("/api/auth/google", {})).statusCode).toBe(400);
    vi.stubEnv("GOOGLE_CLIENT_ID", "");
    const res = await post("/api/auth/google", { credential: "x" });
    vi.stubEnv("GOOGLE_CLIENT_ID", GOOGLE_CLIENT_ID);
    expect(res.statusCode).toBe(503);
  });
});

describe("GET /api/auth/me and POST /api/auth/logout", () => {
  it("me returns the user from the DB for a valid session, null without one", async () => {
    m.userFindUnique.mockResolvedValue(USER);
    const res = await app.inject({ url: "/api/auth/me", headers: { cookie: await sessionCookie("USER", "u1") } });
    expect(res.json()).toEqual({ user: USER });
    expect((await app.inject({ url: "/api/auth/me" })).json()).toEqual({ user: null });
  });

  it("me clears the cookie of a deleted user", async () => {
    m.userFindUnique.mockResolvedValue(null);
    const res = await app.inject({ url: "/api/auth/me", headers: { cookie: await sessionCookie("USER", "gone") } });
    expect(res.json()).toEqual({ user: null });
    expect(res.headers["set-cookie"]).toMatch(/^lt_session=; .*Max-Age=0/);
  });

  it("logout clears the cookie and audits the sign-out", async () => {
    const res = await app.inject({ method: "POST", url: "/api/auth/logout", headers: { cookie: await sessionCookie("USER", "u1"), "content-type": "application/json" }, payload: "{}" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(res.headers["set-cookie"]).toMatch(/^lt_session=; Path=\/; Max-Age=0; HttpOnly; SameSite=Lax/);
    expect(m.auditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "auth.signout", userId: "u1" }));
  });
});

describe("cross-site form posts (login CSRF)", () => {
  it.each([
    ["text/plain", '{"email":"att@x.test","password":"P","x":"="}'],
    ["application/x-www-form-urlencoded", "email=att%40x.test&password=P"],
    ["multipart/form-data; boundary=x", "--x--"],
  ])("refuses %s on every auth POST with 415", async (contentType, payload) => {
    m.userFindUnique.mockResolvedValue({ ...USER, password: hash });
    for (const url of ["/api/auth/login", "/api/auth/register", "/api/auth/google", "/api/auth/logout"]) {
      const res = await app.inject({ method: "POST", url, headers: { "content-type": contentType }, payload });
      expect(res.statusCode).toBe(415);
      expect(res.json()).toEqual({ error: "Content-Type must be application/json." });
      expect(res.headers["set-cookie"]).toBeUndefined();
    }
  });

  it("refuses a POST with no content type", async () => {
    const res = await app.inject({ method: "POST", url: "/api/auth/logout" });
    expect(res.statusCode).toBe(415);
  });

  it("accepts application/json with a charset and application/*+json", async () => {
    m.userFindUnique.mockResolvedValue({ ...USER, password: hash });
    for (const ct of ["application/json; charset=utf-8", "application/vnd.api+json"]) {
      const res = await app.inject({ method: "POST", url: "/api/auth/login", headers: { "content-type": ct }, payload: JSON.stringify({ email: USER.email, password: PASSWORD }) });
      expect(res.statusCode).toBe(200);
    }
  });
});
