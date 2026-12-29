import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import type { CourtsView } from "@/types/views/courts";

const prisma = vi.hoisted(() => ({ suppression: { findMany: vi.fn() }, position: { findMany: vi.fn() }, mediaAsset: { findMany: vi.fn() } }));
vi.mock("@/lib/db", () => ({ prisma }));
import { sessionCookie, testApp } from "./helpers";

let app: FastifyInstance;
beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });

const term = (name: string) => ({ id: `t-${name.length}`, startDate: new Date("2025-01-02"), sourceUrl: "https://court.example/judges", source: null, person: { id: `p-${name}`, name, photoUrl: null }, portfolios: [] });
const pos = (catalogueKey: string, ...names: string[]) => ({ id: catalogueKey, institutionId: "i", catalogueKey, title: catalogueKey, tenures: names.map(term) });
beforeEach(() => {
  prisma.suppression.findMany.mockResolvedValue([]);
  prisma.mediaAsset.findMany.mockResolvedValue([]);
  prisma.position.findMany.mockResolvedValue([
    pos("union.chief-justice", "Surya Kant"),
    pos("hc.delhi.chief-justice", "Chief Delhi"), pos("hc.delhi.judges", "Judge One", "Judge Second", "Chief Delhi"),
    pos("hc.patna.chief-justice"), pos("hc.patna.judges"),
  ]);
});
const get = (cookie?: string) => app.inject({ url: "/api/views/courts", headers: cookie ? { cookie } : {} });

it("gives each court's Chief Justice and how many judges are on record", async () => {
  const view = (await get()).json<CourtsView>();
  expect(view.supreme).toEqual({ name: "Surya Kant", photo: null, since: "2025-01-02", sourceUrl: "https://court.example/judges" });
  expect(view.high).toEqual([
    { key: "hc.delhi", chief: expect.objectContaining({ name: "Chief Delhi" }), judges: 3 },
    { key: "hc.patna", chief: null, judges: null },
  ]);
});
it("names no other judge, to anybody", async () => {
  for (const cookie of [undefined, await sessionCookie("ADMIN")]) expect((await get(cookie)).body).not.toMatch(/Judge One|Judge Second/);
});
it("leaves out a hidden Chief Justice", async () => {
  prisma.suppression.findMany.mockResolvedValue([{ entityType: "Person", entityId: "p-Chief Delhi", field: "*" }, { entityType: "Person", entityId: "p-Surya Kant", field: "*" }]);
  const res = await get();
  expect(res.body).not.toMatch(/Chief Delhi|Surya Kant/);
  expect(res.json<CourtsView>()).toMatchObject({ supreme: null, high: [{ key: "hc.delhi", chief: null, judges: 3 }, {}] });
});
it("does not show a former Chief Justice: one no longer among the court's judges", async () => { // an Acting Chief Justice does not close the old term
  prisma.position.findMany.mockResolvedValue([
    pos("hc.delhi.chief-justice", "Left The Court"), pos("hc.delhi.judges", "Judge One", "Judge Second"),
    pos("hc.patna.chief-justice", "No List Yet"), pos("hc.patna.judges"),
    pos("hc.allahabad.chief-justice", "Not In Its List"), pos("hc.allahabad.judges", "Judge Third"), // that court lists its Chief Justice elsewhere
  ]);
  const chief = Object.fromEntries((await get()).json<CourtsView>().high.map((h) => [h.key, h.chief?.name ?? null]));
  expect(chief).toEqual({ "hc.delhi": null, "hc.patna": "No List Yet", "hc.allahabad": "Not In Its List" });
});
it("takes no parameters", async () => { expect((await app.inject({ url: "/api/views/courts?x=1" })).statusCode).toBe(400); });
