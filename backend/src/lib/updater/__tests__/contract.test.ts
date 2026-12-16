import { describe, it, expect, vi, beforeEach } from "vitest";
import { z } from "zod";
import { fakePrisma } from "./fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("./fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { runAdapter } from "../run";
import { checkAdapter, proposalSchema } from "../contract";
import { doc, testAdapter } from "./test-adapter";
import type { Proposal } from "../types";

const schema = proposalSchema("person", "update", z.object({ stateCode: z.string(), note: z.string().optional() }).strict(), true);
const prop = (after: Record<string, unknown>): Proposal =>
  ({ entityType: "person", op: "update", matchKey: "t:1", person: { system: "t", value: "1", name: "Narendra Modi" }, after, sourceUrl: "https://example.org/x" });
const strictAdapter = (proposals: Proposal[], extra = {}) => ({ ...testAdapter([doc("a", proposals)]), schema, ...extra });

beforeEach(() => { fake.current = fakePrisma({ person: [{ id: "p1", name: "Narendra Modi", dateOfBirth: null, photoUrl: null, stateCode: null, constituency: null, assets: null, criminalCases: null }] }); });

describe("schema enforcement", () => {
  it("fails the run on an unknown key, stores nothing, and does not echo the value", async () => {
    await expect(runAdapter(strictAdapter([prop({ stateCode: "GJ", phone: "9876543210" })]))).rejects.toThrow(/violates its schema at after/);
    await expect(runAdapter(strictAdapter([prop({ stateCode: "GJ", phone: "9876543210" })]))).rejects.not.toThrow(/9876543210/);
    expect(fake.current.rows("changeProposal")).toHaveLength(0);
    expect(fake.current.rows("updateRun")[0]).toMatchObject({ status: "failed" });
  });

  it("accepts valid proposals and redacts declared free-text fields before storing", async () => {
    const a = strictAdapter([prop({ stateCode: "GJ", note: "call 98765 43210 re Modi" })], { freeTextFields: ["note"] });
    expect((await runAdapter(a)).status).not.toBe("failed");
    expect(JSON.stringify(fake.current.rows("changeProposal"))).not.toContain("98765");
  });
});

describe("checkAdapter", () => {
  it("rejects bad id, cadence and a freeTextFields typo", () => {
    const ok = { ...testAdapter([]), id: "good-id", schema, freeTextFields: ["note"] };
    expect(() => checkAdapter(ok)).not.toThrow();
    expect(() => checkAdapter({ ...ok, id: "Bad_Id" })).toThrow(/kebab/);
    expect(() => checkAdapter({ ...ok, cadence: "every day" })).toThrow(/cron/);
    expect(() => checkAdapter({ ...ok, freeTextFields: ["nope"] })).toThrow(/not a key/);
  });

  it("no adapter calls global fetch( directly", async () => {
    const { readdirSync, readFileSync } = await import("fs");
    const { join } = await import("path");
    const dir = join(__dirname, "../adapters");
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) expect(readFileSync(join(dir, f), "utf8")).not.toMatch(/(?<![.\w])fetch\([^)]/);
  });
});
