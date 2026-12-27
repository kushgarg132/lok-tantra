import { describe, it, expect, vi, beforeEach } from "vitest";
import { z } from "zod";
import { fakePrisma } from "./fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("./fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));
vi.mock("@/lib/observability/logger", () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { runAdapter } from "../run";
import { AdapterSchemaError, assertProposals, checkAdapter, proposalSchema } from "../contract";
import { doc, testAdapter } from "./test-adapter";
import type { Proposal } from "../types";

const schema = proposalSchema("person", "update", z.object({ stateCode: z.string(), note: z.string().optional() }).strict(), true);
const prop = (after: Record<string, unknown>): Proposal =>
  ({ entityType: "person", op: "update", matchKey: "t:1", person: { system: "t", value: "1", name: "Narendra Modi" }, after, sourceUrl: "https://example.org/x" });
const strictAdapter = (proposals: Proposal[], extra = {}) => ({ ...testAdapter([doc("a", proposals)]), schema, ...extra });

beforeEach(() => { fake.current = fakePrisma({ person: [{ id: "p1", name: "Narendra Modi", dateOfBirth: null, photoUrl: null, stateCode: null, constituency: null }] }); });

describe("schema enforcement", () => {
  it("fails the run on an unknown key, stores nothing, and does not echo the value", async () => {
    const err = await runAdapter(strictAdapter([prop({ stateCode: "GJ", phone: "9876543210" })])).catch((e: Error) => e);
    expect(err).toBeInstanceOf(AdapterSchemaError);
    expect((err as Error).message).toMatch(/violates its schema at after/);
    expect((err as Error).message).not.toContain("9876543210");
    expect(fake.current.rows("changeProposal")).toHaveLength(0);
    expect(fake.current.rows("updateRun")[0]).toMatchObject({ status: "failed" });
  });

  it("accepts valid proposals and redacts declared free-text fields before storing", async () => {
    const pii = "Call 98765 43210 or mail raj@example.com. PAN ABCDE1234F. Aadhaar 1234-5678-9012.\nFlat 4, Gandhi Nagar, Jaipur 302001\nHeld the seat since 2019.";
    const a = strictAdapter([prop({ stateCode: "GJ", note: pii })], { freeTextFields: ["note"] });
    expect((await runAdapter(a)).status).not.toBe("failed");
    const stored = JSON.stringify(fake.current.rows("changeProposal"));
    for (const bad of ["98765", "raj@", "ABCDE1234F", "5678-9012", "Gandhi", "302001"]) expect(stored).not.toContain(bad);
    expect(stored).toContain("Held the seat since 2019");
  });

  it("accepts AI requests only on a schema that allows them (Story 5.7), and only for the summary field", () => {
    const aiSchema = proposalSchema("person", "update", z.object({ stateCode: z.string(), note: z.string().optional() }).strict(), true, true);
    const ok = { ...prop({ stateCode: "GJ" }), ai: [{ kind: "bill", field: "summary", text: "t" }, { kind: "judgment", text: "t" }] };
    expect(aiSchema.safeParse(ok).success).toBe(true);
    expect(schema.safeParse(ok).success).toBe(false); // no ai without the flag
    expect(aiSchema.safeParse({ ...prop({ stateCode: "GJ" }), ai: [{ kind: "bill", field: "note", text: "t" }] }).success).toBe(false);
    expect(aiSchema.safeParse({ ...prop({ stateCode: "GJ" }), ai: [{ kind: "bill", text: "t" }] }).success).toBe(false);
    expect(aiSchema.safeParse({ ...prop({ stateCode: "GJ" }), ai: [{ kind: "judgment", text: "t", done: true }] }).success).toBe(false);
    const base = { ...testAdapter([]), id: "good-id" };
    expect(() => checkAdapter({ ...base, schema: aiSchema })).not.toThrow();
    expect(() => checkAdapter({ ...base, schema: aiSchema, latestWins: true })).toThrow(/latestWins adapter cannot propose AI/);
    expect(() => checkAdapter({ ...base, schema, latestWins: true })).not.toThrow();
  });

  it("redacts AI input text before it is stored or sent (Story 5.7)", async () => {
    const p: Proposal = { ...prop({ stateCode: "GJ" }), ai: [{ kind: "bill", field: "summary", text: "Contact 98765 43210. The Bill amends section 2." }] };
    await runAdapter({ ...testAdapter([doc("a", [p])]), schema: z.any() });
    const stored = JSON.stringify(fake.current.rows("changeProposal")[0].aiInput);
    expect(stored).not.toContain("98765");
    expect(stored).toContain("The Bill amends section 2.");
  });

  it("names the field path inside a union schema, not (root)", () => {
    const union = { id: "u", schema: z.union([schema, proposalSchema("tenure", "close", z.object({ endDate: z.string() }).strict())]) };
    expect(() => assertProposals(union, "d", [prop({ stateCode: 7 })])).toThrow(/at after\.stateCode/);
  });
});

describe("checkAdapter", () => {
  it("rejects bad id, cadence and a freeTextFields typo", () => {
    const ok = { ...testAdapter([]), id: "good-id", schema, freeTextFields: ["note"] };
    expect(() => checkAdapter(ok)).not.toThrow();
    expect(() => checkAdapter({ ...ok, id: "Bad_Id" })).toThrow(/kebab/);
    expect(() => checkAdapter({ ...ok, cadence: "every day" })).toThrow(/cron/);
    expect(() => checkAdapter({ ...ok, cadence: "a b c d e" })).toThrow(/cron/);
    expect(() => checkAdapter({ ...ok, cadence: "0 0 * * * *" })).toThrow(/cron/);
    expect(() => checkAdapter({ ...ok, freeTextFields: ["nope"] })).toThrow(/not a key/);
    expect(() => checkAdapter({ ...ok, importTypes: ["csv", "pdf"] })).not.toThrow();
    expect(() => checkAdapter({ ...ok, importTypes: ["docx" as never] })).toThrow(/importTypes "docx"/);
  });

  it("rejects a schema that lets unknown keys through, and a non-string free-text field", () => {
    const base = { ...testAdapter([]), id: "good-id" };
    expect(() => checkAdapter({ ...base, schema: z.any() })).toThrow(/strict/);
    expect(() => checkAdapter({ ...base, schema: proposalSchema("person", "update", z.object({ note: z.string() })) })).toThrow(/loose at after/);
    expect(() => checkAdapter({ ...base, schema: proposalSchema("person", "update", z.object({ a: z.record(z.string()) }).strict()) })).toThrow(/loose at after\.a/);
    const arr = proposalSchema("person", "update", z.object({ notes: z.array(z.string()) }).strict());
    expect(() => checkAdapter({ ...base, schema: arr, freeTextFields: ["notes"] })).toThrow(/must be a string/);
    const list = (value: z.ZodTypeAny) => ({ ...base, schema: proposalSchema("person", "update", z.object({ notes: z.array(z.object({ text: value }).strict()) }).strict()), freeTextFields: ["notes"] });
    expect(() => checkAdapter(list(z.string().optional()))).not.toThrow(); // rows of strings (Story 10.10)
    expect(() => checkAdapter(list(z.number()))).toThrow(/must be a string/);
  });

  it("no adapter reaches the network except through httpGet", async () => {
    const { readdirSync, readFileSync } = await import("fs");
    const { join } = await import("path");
    const dir = join(__dirname, "../adapters");
    const files = (readdirSync(dir, { recursive: true }) as string[]).filter((x) => x.endsWith(".ts") && !x.split(/[\\/]/).includes("__tests__"));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src, f).not.toMatch(/(?<![.\w])fetch\s*\(\s*[^)\s]|globalThis\.fetch\b|=\s*fetch\b/); // a call with an argument; the `async fetch()` method is the adapter API
      expect(src, f).not.toMatch(/from\s+["'](?:node:)?(?:https?|net|tls|undici|axios|node-fetch|got)["']/);
    }
  });
});
