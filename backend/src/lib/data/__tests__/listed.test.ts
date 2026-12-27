import { describe, it, expect, vi } from "vitest";

// Story 8.12: former members without an Office stay out of every place that reads the public list.
const m = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/data/district-gate", () => ({ gatedPeople: async () => ["gated"] })); // Story 11.3
vi.mock("@/lib/db", () => ({ prisma: { person: { findMany: m.findMany } } }));
vi.mock("@/lib/etl/queue", () => ({ imageIngestQueue: { add: vi.fn() } }));
vi.mock("@/lib/data/suppression", async (orig) => ({ ...(await orig<object>()), loadSuppressions: vi.fn(async () => new Map()), withSuppression: (_s: unknown, _e: string, r: unknown) => r, withNested: (_s: unknown, _e: string, r: unknown) => r }));

import { LISTED } from "@/lib/data/representatives";
import { batchIngestPersonMedia } from "@/lib/media/ingestion";
import { indexRepresentatives } from "@/lib/search/indexers/representatives.indexer";

describe("LISTED", () => {
  it("is applied by the search indexer and the photo import", async () => {
    m.findMany.mockResolvedValue([]);
    await indexRepresentatives({} as never);
    await batchIngestPersonMedia();
    expect(m.findMany.mock.calls[0][0].where).toEqual({ AND: [LISTED, { id: { notIn: ["gated"] } }] });
    expect(m.findMany.mock.calls[0][0].select.candidacies.where).toEqual({ status: "contested" }); // Story 10.7: not a withdrawn nomination
    expect(m.findMany.mock.calls[1][0].where).toEqual({ photoUrl: null, ...LISTED });
  });
});
