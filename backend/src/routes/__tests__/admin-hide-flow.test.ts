import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import type { FastifyInstance } from "fastify";

// AC 4 end to end: the real writer and the real timeline reader over one stateful fake database.
const db = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const sup: Row[] = [];
  const events: Row[] = [];
  const timeline: Row[] = [
    { id: "ev1", date: new Date("1950-01-26"), displayDate: "1950", title: "Republic Day", description: "Constitution in force", category: "constitution", significance: 5 },
    { id: "ev2", date: new Date("1951-10-25"), displayDate: "1951", title: "First election", description: "Lok Sabha polls", category: "elections", significance: 5 },
  ];
  let n = 0;
  const notIns: string[][] = [];
  const visible = (where: Row | undefined) => {
    const notIn = ((where?.AND as Row[] | undefined)?.[1]?.id as { notIn?: string[] } | undefined)?.notIn ?? [];
    notIns.push(notIn);
    return timeline.filter((r) => !notIn.includes(r.id as string));
  };
  const prisma = {
    $transaction: async (arg: unknown) => (typeof arg === "function" ? (arg as (t: unknown) => unknown)(prisma) : Promise.all(arg as unknown[])),
    suppression: {
      create: async ({ data }: { data: Row }) => {
        if (sup.some((s) => s.entityType === data.entityType && s.entityId === data.entityId && s.field === data.field)) {
          const { Prisma } = await import("@prisma/client");
          throw new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "5" });
        }
        const row = { id: `s${++n}`, createdAt: new Date(), ...data };
        sup.push(row); return row;
      },
      findUnique: async ({ where }: { where: { id: string } }) => sup.find((s) => s.id === where.id) ?? null,
      deleteMany: async ({ where }: { where: { id: string } }) => { const i = sup.findIndex((s) => s.id === where.id); if (i < 0) return { count: 0 }; sup.splice(i, 1); return { count: 1 }; },
      findMany: async ({ where }: { where?: { entityType?: string | { in: string[] } } }) =>
        sup.filter((s) => { const e = where?.entityType; return !e || (typeof e === "string" ? s.entityType === e : e.in.includes(s.entityType as string)); }),
      count: async () => sup.length,
    },
    entityEvent: { create: async ({ data }: { data: Row }) => { events.push(data); return data; } },
    timelineEvent: {
      findMany: async ({ where }: { where?: Row }) => visible(where).map((r) => ({ ...r })),
      count: async ({ where }: { where?: Row }) => visible(where).length,
      findUnique: async ({ where }: { where: { id: string } }) => timeline.find((r) => r.id === where.id) ?? null,
    },
  };
  return { prisma, sup, events, notIns };
});
vi.mock("@/lib/db", () => ({ prisma: db.prisma }));
vi.mock("@/lib/audit/service", () => ({ auditEvent: async () => undefined, queryAuditLog: vi.fn(), getAuditStats: vi.fn() }));
vi.mock("@/lib/search/drop", () => ({ dropSearchDocs: async () => 0 }));

import { testApp, sessionCookie } from "./helpers";

let app: FastifyInstance;
let admin: string;
beforeAll(async () => { app = await testApp(); admin = await sessionCookie("ADMIN"); });
afterAll(async () => { await app.close(); });

const timeline = async () => (await app.inject({ method: "GET", url: "/api/timeline" })).json() as { data: { id: string; description: string | null }[]; total: number };
const hide = (ref: string) => app.inject({ method: "POST", url: "/api/admin/suppressions", headers: { cookie: admin }, payload: { ref, reason: "notice" } });
const unhide = (id: string) => app.inject({ method: "DELETE", url: `/api/admin/suppressions/${id}`, headers: { cookie: admin } });

describe("hide and unhide through the admin API", () => {
  it("a whole-row hide drops the Fact from the public route at once, and delete brings it back", async () => {
    expect((await timeline()).data.map((r) => r.id)).toEqual(["ev1", "ev2"]);
    const res = await hide("TimelineEvent.*#ev1");
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ entityFound: true });
    db.notIns.length = 0;
    const after = await timeline();
    expect(db.notIns.some((n) => n.includes("ev1"))).toBe(true); // the reader really filtered in SQL, so the fake is not passing vacuously
    expect(after.data.map((r) => r.id)).toEqual(["ev2"]);
    expect(after.total).toBe(1);
    expect((await hide("TimelineEvent.*#ev1")).statusCode).toBe(409);
    expect((await unhide(res.json().id)).statusCode).toBe(200);
    expect((await timeline()).data.map((r) => r.id)).toEqual(["ev1", "ev2"]);
    expect(db.events.map((e) => e.eventType)).toEqual(["suppression.created", "suppression.deleted"]);
    expect(JSON.stringify(db.events)).not.toContain("Republic Day"); // the log of a hide never carries the Fact
  });

  it("a field hide nulls only that field", async () => {
    const res = await hide("TimelineEvent.description#ev2");
    const row = (await timeline()).data.find((r) => r.id === "ev2")!;
    expect(row.description).toBeNull();
    await unhide(res.json().id);
    expect((await timeline()).data.find((r) => r.id === "ev2")!.description).toBe("Lok Sabha polls");
  });
});
