import { describe, it, expect, vi } from "vitest";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));

import { districtConstituencies as adapter } from "../district-constituencies";

const j = (kind: string, code: string, parentId = "rj", validTo: Date | null = null) => ({ id: code, kind, code, parentId, validTo });
const jurisdiction = [j("AC", "AC-IN-RJ-1"), j("AC", "AC-IN-RJ-2"), j("PC", "PC-IN-RJ-1"), j("DISTRICT", "LGD-1"), j("DISTRICT", "LGD-2"), j("DISTRICT", "LGD-3", "br"), j("DISTRICT", "LGD-4", "rj", new Date())];
const parse = (rows: string, stored: [string, string][] = []) => {
  fake.current = fakePrisma({ jurisdiction, districtConstituency: stored.map(([constituencyId, code]) => ({ id: constituencyId + code, constituencyId, district: { code } })) });
  return adapter.parse({ key: "m", url: "https://example.org/", contentType: "text/csv", body: `constituency,district\n${rows}` });
};

describe("district-constituencies", () => {
  it("groups the rows of a Constituency, creates, updates and skips what is stored", async () => {
    const ps = await parse("PC-IN-RJ-1,2\nPC-IN-RJ-1,LGD-1\nPC-IN-RJ-1,1\nAC-IN-RJ-1,1\nAC-IN-RJ-2,2\n", [["AC-IN-RJ-1", "LGD-1"], ["AC-IN-RJ-2", "LGD-1"]]);
    expect(ps.map((p) => [p.op, p.entityId, p.after.districts, p.group])).toEqual([
      ["create", "PC-IN-RJ-1", ["LGD-1", "LGD-2"], "IN-RJ"], ["update", "AC-IN-RJ-2", ["LGD-2"], "IN-RJ"],
    ]);
  });

  it.each<[string, RegExp]>([
    ["RJ-1,1", /must be a code like/], ["AC-IN-RJ-1,Jaipur", /must be an LGD code/], ["AC-IN-RJ-9,1", /not a current constituency/],
    ["AC-IN-RJ-1,9", /LGD-9 is not a current District/], ["AC-IN-RJ-1,4", /LGD-4 is not a current District/], ["AC-IN-RJ-1,3", /different States/], ["", /no rows/],
    [Array.from({ length: 501 }, (_, i) => `AC-IN-RJ-${i + 1},1`).join("\n"), /one State at a time/],
  ])("refuses %#", async (rows, why) => { await expect(parse(rows)).rejects.toThrow(why); });
});
