import { z } from "zod";
import type { Proposal, RawDoc, SourceAdapter } from "../types";

/** Adapter over fixed docs: each doc body is a JSON array of proposals. */
export function testAdapter(docs: RawDoc[], counts = { active: 20, total: 100 }): SourceAdapter & { parsed: string[] } {
  const parsed: string[] = [];
  return {
    id: "test-source", scraperSource: "ADR_MYNETA", cadence: "0 * * * *", schema: z.any(), expectsItems: true, parsed,
    fetch: async () => docs,
    parse: async (d) => { parsed.push(d.key); return JSON.parse(d.body) as Proposal[]; },
    recordCounts: async () => counts,
  };
}

export const doc = (key: string, proposals: Proposal[]): RawDoc =>
  ({ key, url: `https://example.org/${key}`, body: JSON.stringify(proposals), contentType: "application/json" });
