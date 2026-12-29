import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({ suppression: { findMany: vi.fn() }, person: { findMany: vi.fn() }, mediaAsset: { findMany: vi.fn() } }));
vi.mock("@/lib/db", () => ({ prisma }));
import { testApp } from "./helpers";

let app: FastifyInstance;
beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
const people = [{ id: "b", name: "Bina" }, { id: "a", name: "Asha" }, { id: "h", name: "HIDDEN" }, { id: "c", name: "Chitra" }]
  .map((p) => ({ ...p, photoUrl: `https://commons.wikimedia.org/wiki/Special:FilePath/${p.id}.jpg?width=400` }));
beforeEach(() => {
  prisma.suppression.findMany.mockResolvedValue([{ entityType: "Person", entityId: "h", field: "photoUrl" }]);
  prisma.person.findMany.mockResolvedValue(people);
  prisma.mediaAsset.findMany.mockResolvedValue(people.map((p) => ({ entityId: p.id, sourceUrl: `https://commons.wikimedia.org/wiki/File:${p.id}.jpg`, variants: { avatar: "/s", card: "/l", licence: "CC0", author: `Author ${p.id}` } })));
});

it("lists person, author, licence and file page, A to Z, a page at a time, without hidden photos", async () => {
  const get = async (q: string) => (await app.inject({ url: `/api/views/photo-credits${q}` })).json();
  expect(await get("?limit=2")).toEqual({ total: 3, items: [
    { name: "Asha", author: "Author a", licence: "CC0", page: "https://commons.wikimedia.org/wiki/File:a.jpg" },
    { name: "Bina", author: "Author b", licence: "CC0", page: "https://commons.wikimedia.org/wiki/File:b.jpg" },
  ] });
  expect((await get("?limit=2&offset=2")).items.map((i: { name: string }) => i.name)).toEqual(["Chitra"]);
  expect((await app.inject({ url: "/api/views/photo-credits?limit=101" })).statusCode).toBe(400);
});
