import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fakePrisma } from "../../__tests__/fake-prisma";

const fake = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof import("../../__tests__/fake-prisma").fakePrisma> }));
vi.mock("@/lib/db", () => ({ get prisma() { return fake.current.prisma; } }));

import { statesUtsFile } from "../../../../../prisma/data/eci";
import { assertProposals } from "../../contract";
import { validate } from "../../rules";
import { LGD_STATES, lgd, readDistricts } from "../lgd";

const CSV = readFileSync(join(__dirname, "../__fixtures__/lgd/districts.csv"), "utf8");
const doc = (body: string) => ({ key: "districts", url: "https://lgdirectory.gov.in/", contentType: "text/csv", body });
const HEAD = "State Code,District Code,District Name (In English)\n";
const row = (no: number, name: string, state = "IN-RJ", validTo: Date | null = null) => ({ id: `j${no}`, kind: "DISTRICT", code: `LGD-${no}`, name, validTo, parent: { code: state } });
async function parse(body: string, jurisdiction: ReturnType<typeof row>[] = []) {
  fake.current = fakePrisma({ jurisdiction });
  const ps = await lgd.parse(doc(body));
  assertProposals(lgd, "districts", ps);
  return ps.map((p) => ({ op: p.op, key: p.matchKey, after: p.after, checks: validate(p, { now: new Date() }) }));
}
const today = new Date().toISOString().slice(0, 10);

describe("lgd", () => {
  it("maps every LGD State code to one of the 36 States and Union Territories", () => {
    expect(Object.values(LGD_STATES).sort()).toEqual(statesUtsFile.rows.map((s) => s.isoCode).sort());
  });

  it("opens the Districts of a State's first list without a date, a renamed one with its other name", async () => {
    const ps = await parse(CSV);
    expect(ps.map((p) => [p.op, p.key, p.checks])).toEqual([["create", "lgd:LGD-9001", []], ["create", "lgd:LGD-9002", []], ["create", "lgd:LGD-9003", []]]);
    expect(ps[0].after).toEqual({ code: "LGD-9001", name: "Examplepur", state: "IN-RJ", validFrom: null, aliases: [] });
    expect(ps[2].after.aliases).toEqual([{ name: "Chhatrapati Sambhajinagar", lang: "en", script: "Latn" }]);
  });

  it("a split closes the old District and opens the new ones, all held for the date of the order", async () => {
    const ps = await parse(`${HEAD}8,2,Newpur\n8,3,Oldpur East\n`, [row(1, "Oldpur"), row(9, "Elsewhere", "IN-BR")]);
    expect(ps).toEqual([
      { op: "create", key: "lgd:LGD-2", after: expect.objectContaining({ validFrom: today }), checks: ["district_change"] },
      { op: "create", key: "lgd:LGD-3", after: expect.objectContaining({ validFrom: today }), checks: ["district_change"] },
      { op: "close", key: "lgd:LGD-1", after: { validTo: today }, checks: ["district_change"] }, // Bihar is not in the file: untouched
    ]);
  });

  it("applies a rename, holds a move to another State and a reopening, and proposes nothing for a repeat", async () => {
    const stored = [row(1, "Oldname"), row(2, "Mover", "IN-UP"), row(3, "Back", "IN-RJ", new Date("2020-01-01")), row(4, "Same")];
    const ps = await parse(`${HEAD}8,1,Newname\n8,2,Mover\n8,3,Back\n8,4,Same\n`, stored);
    expect(ps.map((p) => [p.op, p.after, p.checks])).toEqual([
      ["update", { name: "Newname", aliases: [] }, []], ["update", { state: "IN-RJ" }, ["district_change"]], ["update", { validTo: null }, ["district_change"]],
    ]);
  });

  it("refuses a file that leaves out many Districts of a State", async () => {
    await expect(parse(`${HEAD}8,1,D1\n`, Array.from({ length: 6 }, (_, i) => row(i + 1, `D${i + 1}`)))).rejects.toThrow(/leaves out 5 of the 6/);
  });

  it.each([
    ["no header", "a,b\n1,2\n", /no header row/], ["unknown State", `${HEAD}99,1,X\n`, /row 2: unknown State Code/], ["bad code", `${HEAD}8,x,X\n`, /not a number/],
    ["no name", `${HEAD}8,1,\n`, /no District name/], ["twice", `${HEAD}8,1,X\n8,1,Y\n`, /row 3: District Code 1 is there twice/], ["empty", HEAD, /lists no District/],
  ])("refuses a file with %s", (_n, body, why) => { expect(() => readDistricts(body)).toThrow(why); });
});
