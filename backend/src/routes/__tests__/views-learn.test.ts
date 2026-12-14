import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({ learningPath: { findMany: vi.fn() } }));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = () => app.inject({ method: "GET", url: "/api/views/learn" });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/views/learn", () => {
  it("answers the paths with their modules", async () => {
    const path = {
      id: "p1", title: "Constitution Basics", description: "Start here", level: "beginner",
      estimatedHours: 2.5, prerequisites: [],
      modules: [{ id: "m1", title: "Preamble", description: "We the people", type: "explainer", content: "Text", estimatedMinutes: 15, order: 1 }],
    };
    prisma.learningPath.findMany.mockResolvedValue([path]);

    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ paths: [path] });
    expect(prisma.learningPath.findMany).toHaveBeenCalledWith({
      // No slug, color or timestamps: the dashboard does not render them.
      select: {
        id: true, title: true, description: true, level: true, estimatedHours: true, prerequisites: true,
        modules: {
          select: { id: true, title: true, description: true, type: true, content: true, estimatedMinutes: true, order: true },
          orderBy: { order: "asc" },
        },
      },
      orderBy: { createdAt: "asc" },
    });
  });

  it("answers no paths for an empty DB", async () => {
    prisma.learningPath.findMany.mockResolvedValue([]);
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ paths: [] });
  });

  it("answers the 500 envelope on a DB error", async () => {
    prisma.learningPath.findMany.mockRejectedValue(new Error("connection refused"));
    const res = await get();
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});
