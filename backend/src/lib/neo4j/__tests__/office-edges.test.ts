import { describe, expect, it, vi } from "vitest";
import { OFFICE_LINKS } from "@/data/office-links";
import { OFFICE_CARDS } from "@/data/office-cards";
import { plannedEdges, replaceOfficeEdges } from "../office-edges";

const planned = plannedEdges(OFFICE_LINKS, "2026-12-29");
const find = (from: string, to: string) => planned.filter((e) => e.from === from && e.to === to);

describe("plannedEdges", () => {
  it("maps each kind to one relationship type, for links in force on the date", () => {
    expect(Object.fromEntries(OFFICE_LINKS.map((l) => [l.kind, planned.find((e) => e.from === l.from && e.to === l.to)?.type]))).toEqual({
      appoints: "APPOINTS", elects: "ELECTS", "answers-to": "ANSWERS_TO", chairs: "CHAIRS", "reports-to": "REPORTS_TO",
    });
    const link = OFFICE_LINKS[0];
    const dated = [{ ...link, end: "2024-01-01" }, { ...link, kind: "chairs" as const, start: "2024-01-02" }];
    expect(plannedEdges(dated, "2024-01-01").map((e) => e.type)).toEqual(["APPOINTS"]);
    expect(plannedEdges(dated, "2024-01-02").map((e) => e.type)).toEqual(["CHAIRS"]);
  });

  it("carries the Article label as the basis", () => {
    expect(find("president", "pm")).toEqual([{ from: "president", to: "pm", type: "APPOINTS", basis: "Article 75(1)" }]);
  });

  it("is idempotent: planning twice gives the same edges, one per pair and type", () => {
    expect(plannedEdges(OFFICE_LINKS, "2026-12-29")).toEqual(planned);
    expect(new Set(planned.map((e) => `${e.from} ${e.type} ${e.to}`)).size).toBe(planned.length);
  });
});

describe("replaceOfficeEdges", () => {
  it("names every endpoint by slug in the parameters, never in the query text", async () => {
    const run = vi.fn(async () => undefined);
    await replaceOfficeEdges(run, "2026-12-29");
    const calls = run.mock.calls as unknown as [string, Record<string, unknown> | undefined][];
    const text = calls.map(([q]) => q).join("\n");
    for (const c of OFFICE_CARDS) expect(text).not.toContain(`"${c.id}"`);
    expect(calls.flatMap(([, p]) => (p?.edges as unknown[]) ?? [])).toHaveLength(planned.length + 1); // + President to High Courts
  });
});
