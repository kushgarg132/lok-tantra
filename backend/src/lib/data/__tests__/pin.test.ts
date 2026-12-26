import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ pairs: vi.fn(), pin: vi.fn(), people: vi.fn(), suppressions: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { pinCodeConstituency: { findMany: db.pairs }, pinCode: { findUnique: db.pin }, person: { findMany: db.people }, suppression: { findMany: db.suppressions } } }));

import { lookupPin } from "../pin";
import { DiscoveryService } from "@/lib/services/discovery.service";

// Story 12.10.
const NOW = new Date("2026-12-27T00:00:00Z");
const source = { id: "src_pin_areas", name: "pin-areas", publisher: "Department of Posts", url: "https://www.data.gov.in/x", licence: "GODL", permissionStatus: "open" };
const pair = (no: number, name: string, share: number) => ({ share, lastCheckedAt: new Date("2026-12-26"), source, jurisdiction: { id: `j${no}`, code: `PC-IN-BR-${no}`, name, kind: "PC", parent: { id: "br", code: "IN-BR", name: "Bihar" } } });
beforeEach(() => { vi.resetAllMocks(); db.suppressions.mockResolvedValue([]); db.people.mockResolvedValue([]); db.pin.mockResolvedValue(null); db.pairs.mockResolvedValue([pair(30, "Patna Sahib", 86), pair(20, "Nalanda", 14)]); });

describe("lookupPin", () => {
  it("every constituency of the area with its share and Source, marked approximate", async () => {
    expect(await lookupPin("800001", NOW)).toEqual({
      pin: "800001", approximate: true, message: null,
      results: [{ code: "PC-IN-BR-30", name: "Patna Sahib", kind: "PC", share: 86, parent: { code: "IN-BR", name: "Bihar" } }, { code: "PC-IN-BR-20", name: "Nalanda", kind: "PC", share: 14, parent: { code: "IN-BR", name: "Bihar" } }],
      provenance: { source: { id: "src_pin_areas", publisher: "Department of Posts", url: "https://www.data.gov.in/x", licence: "GODL" }, sourceUpdated: null, lastChecked: "2026-12-26T00:00:00.000Z" },
    });
    expect(db.pairs.mock.calls[0][0]).toMatchObject({ where: { pinCode: { code: "800001" } }, orderBy: [{ share: "desc" }, { jurisdictionId: "asc" }] });
  });
  it("an unknown PIN is an empty result with a message", async () => {
    db.pairs.mockResolvedValue([]);
    expect(await lookupPin("999999", NOW)).toEqual({ pin: "999999", approximate: true, results: [], message: "No constituency on record for this PIN code.", provenance: null });
  });
  it("a hidden constituency is left out; a hidden State is not named", async () => {
    db.suppressions.mockResolvedValue([{ entityType: "Jurisdiction", entityId: "j30", field: "*" }, { entityType: "Jurisdiction", entityId: "br", field: "*" }]);
    const r = await lookupPin("800001", NOW);
    expect(r.results).toEqual([expect.objectContaining({ name: "Nalanda", parent: null })]); expect(JSON.stringify(r)).not.toMatch(/Patna|Bihar/);
  });
});

it("the old discovery search asks for the MPs of those constituencies, in their State", async () => {
  await DiscoveryService.findRepresentativesByPinCode("800001");
  expect(db.people.mock.calls[0][0].where).toEqual({ chamber: "lok_sabha", OR: [{ constituency: "Patna Sahib", stateCode: "BR" }, { constituency: "Nalanda", stateCode: "BR" }] });
  db.pairs.mockResolvedValue([]); db.people.mockClear();
  expect(await DiscoveryService.findRepresentativesByPinCode("999999")).toEqual([]); expect(db.people).not.toHaveBeenCalled();
});

it("prisma/data/pin-constituencies.json: valid PINs, every one of the 543 seats, shares largest first", () => {
  const file = JSON.parse(readFileSync(join(__dirname, "../../../../prisma/data/pin-constituencies.json"), "utf8")) as Record<string, [string, number][]>;
  const rows = Object.entries(file);
  expect(rows.length).toBeGreaterThan(19_000);
  expect(rows.filter(([pin, seats]) => !/^[1-9]\d{5}$/.test(pin) || !seats.length || seats.some(([c, n], i) => !/^[A-Z]{2}-\d{1,2}$/.test(c) || !Number.isInteger(n) || n < 1 || n > 100 || (i > 0 && n > seats[i - 1][1])))).toEqual([]);
  expect(new Set(rows.flatMap(([, seats]) => seats.map(([c]) => c))).size).toBe(543);
  // Places with a known answer, two of them in the 2022 and 2023 delimitations.
  expect(["110001", "226001", "560001", "682001", "190001", "781001"].map((p) => file[p][0][0])).toEqual(["DL-4", "UP-35", "KA-25", "KL-12", "JK-2", "AS-5"]);
});
