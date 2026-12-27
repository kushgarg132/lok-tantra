import { describe, it, expect } from "vitest";
import { councilFile } from "../eci";
import { COUNCILS } from "@/lib/updater/adapters/council-members";

// Story 10.12 AC 1. Literals from the Representation of the People Act 1950, Third Schedule, and the Andhra Pradesh
// Reorganisation (Amendment) Bill 2015, not computed from the file.
describe("Legislative Council seats", () => {
  it("has the six Councils with their strength, 426 seats in all", () => {
    expect(Object.fromEntries(councilFile.states.map((s) => [s.stateIso, s.seats])))
      .toEqual({ "IN-AP": 58, "IN-BR": 75, "IN-KA": 75, "IN-MH": 78, "IN-TS": 40, "IN-UP": 100 });
    expect(councilFile.states.reduce((n, s) => n + s.seats, 0)).toBe(426);
  });

  it("splits every strength whose official text was read into the five electorates", () => {
    for (const s of councilFile.states) {
      expect(councilFile.sources[s.source], s.stateIso).toBeDefined();
      if (s.split) expect(Object.values(s.split).reduce((a, b) => a + b, 0), s.stateIso).toBe(s.seats);
    }
    expect(councilFile.states.filter((s) => !s.split).map((s) => s.stateIso)).toEqual(["IN-TS"]);
  });

  it("gives every Council an adapter with the same strength", () => {
    expect(COUNCILS.map((c) => [c.state, c.seats]).sort()).toEqual(councilFile.states.map((s) => [s.stateIso, s.seats]).sort());
  });
});
