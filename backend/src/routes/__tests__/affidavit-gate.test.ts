import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Story 10.10: while COVERAGE_PUBLIC is off, declared assets and cases leave the API for an ADMIN only, and never through a
// cache. One Person with an affidavit is stored; the marks below must not be in any answer to anyone else.
const db = vi.hoisted(() => ({ person: vi.fn(), people: vi.fn(), records: vi.fn(), searchPeople: vi.fn(), findBySlug: vi.fn() }));
vi.mock("@/lib/db", () => {
  const empty = { findMany: async () => [], findFirst: async () => null, findUnique: async () => null, count: async () => 0, groupBy: async () => [] };
  const models: Record<string, object> = { person: { ...empty, findUnique: db.person, findMany: db.people }, candidateRecord: { ...empty, findMany: db.records } };
  return { prisma: new Proxy({}, { get: (_, k: string) => models[k] ?? empty }) };
});
vi.mock("@/lib/data/name-search", async (original) => ({ ...(await original<object>()), searchPeople: db.searchPeople }));
vi.mock("@/lib/answer/store", () => ({ findByKey: async () => null, findBySlug: db.findBySlug, isStale: async () => false, replaceCard: vi.fn(), saveCard: vi.fn() }));

import { setRoleLookup } from "@/lib/auth/guard";
import { indexRepresentatives } from "@/lib/search/indexers/representatives.indexer";
import { sessionCookie, testApp } from "./helpers";

const ASSETS = 987654321, CASE = "Section 999 of a made-up Act", FILING = "https://affidavit.example/filing";
const MARKS = [String(ASSETS), CASE, FILING];
const at = new Date("2026-12-20");
const affidavit = {
  id: "a1", totalAssets: BigInt(ASSETS), totalLiabilities: null, education: null, caseCount: 1, filingUrl: FILING, lastCheckedAt: at, sourceUpdatedAt: null, updatedAt: at,
  source: null, cases: [{ id: "k1", text: CASE, sections: null, status: null }],
};
const candidacy = {
  id: "c1", jurisdictionId: "j1", personId: "p1", partyName: null, votes: 1, voteShare: null, result: "won", updatedAt: at, sourceUpdatedAt: null, lastCheckedAt: at, sourceUrl: null, source: null,
  election: { year: 2025, type: "assembly", kind: "general" }, jurisdiction: { id: "j1", code: "AC-IN-BR-1", name: "Example" }, affidavit,
};
const PERSON = { id: "p1", name: "Asha Verma", photoUrl: null, party: null, tenures: [], partyHistory: [], roles: [], electionResults: [], candidacies: [candidacy] };

let app: FastifyInstance;
beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => {
  db.person.mockResolvedValue(PERSON); db.people.mockImplementation(async (q) => (q.where?.tenures?.every ? [] : [PERSON])); // nobody known only by a closed District term
  db.records.mockResolvedValue([candidacy]);
  db.searchPeople.mockResolvedValue({ results: [{ id: "p1", slug: "p1-asha-verma", name: "Asha Verma", matched: null, designation: null, state: null }] });
  db.findBySlug.mockResolvedValue({ key: "k", question: "q", asOf: "2026-12-20", entityRefs: [], builtAt: at,
    card: { slug: "fact-x", block: { type: "table", rows: [{ assets: { total: ASSETS, year: 2025, sourceUrl: FILING } }] } } });
});
afterEach(() => { vi.unstubAllEnvs(); setRoleLookup(async (u) => u.role); });

const PATHS: [name: string, request: { method: "GET" | "POST"; url: string; payload?: object }][] = [
  ["the Power Explorer panel", { method: "GET", url: "/api/graph/person/p1" }],
  ["the representative panel", { method: "GET", url: "/api/representatives/p1" }],
  ["the Person page", { method: "GET", url: "/api/views/person/p1" }],
  ["a stored group card", { method: "GET", url: "/api/answers/fact-x" }],
  ["Ask, 'Is X corrupt?'", { method: "POST", url: "/api/ask", payload: { question: "Is Asha Verma corrupt?" } }],
];
const send = async (r: (typeof PATHS)[number][1], cookie?: string) => app.inject({ ...r, headers: cookie ? { cookie } : {} });
const has = (body: string) => MARKS.some((m) => body.includes(m));

describe.each(PATHS)("%s", (_, request) => {
  it("flag off: an ADMIN sees the affidavit, nobody else does, and no answer may be cached", async () => {
    const admin = await send(request, await sessionCookie("ADMIN"));
    expect(admin.statusCode).toBe(200);
    expect(has(admin.body)).toBe(true);
    if (request.method === "GET") expect(admin.headers["cache-control"]).toBe("private, no-store");
    for (const cookie of [undefined, "lt_session=forged", await sessionCookie("USER"), await sessionCookie("MODERATOR")]) {
      const r = await send(request, cookie);
      expect(has(r.body), cookie).toBe(false);
      if (request.method === "GET") expect(r.headers["cache-control"]).toBe("private, no-store");
    }
    setRoleLookup(async () => "USER"); // demoted since the sign-in
    expect(has((await send(request, await sessionCookie("ADMIN"))).body)).toBe(false);
  });

  it("flag on: everyone sees it", async () => {
    vi.stubEnv("COVERAGE_PUBLIC", "true");
    expect(has((await send(request)).body)).toBe(true);
  });
});

it("without the affidavit the two public panels still answer", async () => {
  expect((await send(PATHS[0][1])).json().data).toMatchObject({ name: "Asha Verma", accountability: { assets: null, criminalCases: null, elections: [{ year: 2025, result: "won" }] } });
  expect((await send(PATHS[1][1])).json().data).toMatchObject({ name: "Asha Verma", assets: null, criminalCases: null });
});

it("the search index never holds affidavit data", async () => {
  const bulk = vi.fn(async (q: { body: unknown[] }) => ({ items: q.body.map(() => ({ index: {} })) }));
  await indexRepresentatives({ bulk } as never);
  const [indexed] = bulk.mock.calls[0];
  expect(JSON.stringify(indexed)).toContain("Asha Verma");
  expect(has(JSON.stringify(indexed))).toBe(false);
  expect(JSON.stringify(db.people.mock.calls.at(-1))).not.toMatch(/affidavit/i);
});

it("only the readers checked here import the affidavit data", () => {
  const src = join(__dirname, "../..");
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === "__tests__" ? [] : e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith(".ts") ? [join(d, e.name)] : []));
  const readers = walk(src).filter((f) => /\b(latestAffidavit|latestAssets|affidavitView|affidavitSelect|candidacySelect|getDeclaredCases)\b|"GroupCandidate"/.test(readFileSync(f, "utf8"))).map((f) => f.slice(src.length + 1)).sort();
  // A new reader needs its own gate (canSeeAffidavits or requireCoveragePublic) and a row in PATHS. group.ts: groups.test.ts.
  expect(readers).toEqual(["lib/answer/intents/declared-cases.ts", "lib/data/affidavit.ts", "lib/data/candidates.ts", "lib/data/group.ts", "lib/data/profiles.ts", "lib/services/discovery.service.ts"]);
});
