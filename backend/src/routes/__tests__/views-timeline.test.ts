import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({ suppression: { findMany: async () => [] }, timelineEvent: { findMany: vi.fn() } }));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = () => app.inject({ method: "GET", url: "/api/views/timeline" });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/views/timeline", () => {
  it("answers the events in date order", async () => {
    const event = {
      id: "e1", displayDate: "15 Aug 1947", title: "Independence",
      description: "India gains independence.", category: "political", significance: "landmark",
    };
    prisma.timelineEvent.findMany.mockResolvedValue([event]);

    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ events: [event] });
    expect(prisma.timelineEvent.findMany).toHaveBeenCalledWith({
      // No date (only the sort key), relatedData or createdAt.
      select: { id: true, displayDate: true, title: true, description: true, category: true, significance: true },
      orderBy: { date: "asc" },
    });
  });

  it("answers no events for an empty DB", async () => {
    prisma.timelineEvent.findMany.mockResolvedValue([]);
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ events: [] });
  });

  it("answers the 500 envelope on a DB error", async () => {
    prisma.timelineEvent.findMany.mockRejectedValue(new Error("connection refused"));
    const res = await get();
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});
