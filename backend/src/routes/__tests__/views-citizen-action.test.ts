import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";

const prisma = vi.hoisted(() => ({ citizenAction: { findMany: vi.fn() } }));
vi.mock("@/lib/db", () => ({ prisma }));

import { testApp } from "./helpers";

let app: FastifyInstance;
const get = () => app.inject({ method: "GET", url: "/api/views/citizen-action" });

beforeAll(async () => { app = await testApp(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { vi.clearAllMocks(); });

describe("GET /api/views/citizen-action", () => {
  it("answers the action guides with steps and template", async () => {
    const action = {
      id: "a1", slug: "rti", title: "File an RTI", description: "Ask a public authority", icon: "clipboard",
      difficulty: "Easy", cost: "₹10", timeline: "30 days", legalBasis: "RTI Act 2005",
      template: "To the PIO...", steps: ["Write the application", "Pay the fee"],
    };
    prisma.citizenAction.findMany.mockResolvedValue([action]);

    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ actions: [action] });
    expect(prisma.citizenAction.findMany).toHaveBeenCalledWith({
      select: {
        id: true, slug: true, title: true, description: true, icon: true, difficulty: true,
        cost: true, timeline: true, legalBasis: true, template: true, steps: true,
      },
      orderBy: { title: "asc" },
    });
  });

  it("answers no actions for an empty DB", async () => {
    prisma.citizenAction.findMany.mockResolvedValue([]);
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ actions: [] });
  });

  it("answers the 500 envelope on a DB error", async () => {
    prisma.citizenAction.findMany.mockRejectedValue(new Error("connection refused"));
    const res = await get();
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "Internal server error" });
  });
});
