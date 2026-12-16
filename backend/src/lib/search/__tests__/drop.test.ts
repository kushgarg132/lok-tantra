import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({ client: null as null | { deleteByQuery: ReturnType<typeof vi.fn> } }));
vi.mock("../client", () => ({ getESClient: () => m.client }));
vi.mock("../retriever", () => ({ HIT_ENTITY: [["person-", "Person"], ["inst-db-", "Institution"]] }));

import { dropSearchDocs } from "../drop";
import { ALL_INDICES } from "../indices";

beforeEach(() => { m.client = { deleteByQuery: vi.fn().mockResolvedValue({ deleted: 1 }) }; });

describe("dropSearchDocs", () => {
  it("does nothing with ES off", async () => {
    m.client = null;
    expect(await dropSearchDocs("Person", "c1")).toBe(0);
  });

  it("deletes the entity's document by id across the indices", async () => {
    expect(await dropSearchDocs("Person", "c1")).toBe(1);
    expect(m.client!.deleteByQuery).toHaveBeenCalledWith(expect.objectContaining({ index: ALL_INDICES, ignore_unavailable: true, conflicts: "proceed", query: { ids: { values: ["person-c1"] } } }), { requestTimeout: 5000, maxRetries: 0 });
  });

  it("an entity without its own document drops nothing, and no match is not an error", async () => {
    expect(await dropSearchDocs("Tenure", "t1")).toBe(0);
    expect(m.client!.deleteByQuery).not.toHaveBeenCalled();
    m.client!.deleteByQuery.mockResolvedValue({ deleted: 0 });
    expect(await dropSearchDocs("Institution", "i1")).toBe(0);
  });
});
