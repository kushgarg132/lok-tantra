import { describe, it, expect, vi, beforeEach } from "vitest";

// Story 8.3 review: Office readers skip seat Positions; closeJurisdiction never reopens or moves a close.
const prisma = vi.hoisted(() => ({
  suppression: { findMany: async () => [] }, // Story 8.5: nothing hidden
  institution: { findUnique: vi.fn(), findMany: vi.fn() },
  jurisdiction: { findUnique: vi.fn(), update: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/data/tenure", () => ({ getActiveTenuresForPositions: vi.fn(async () => new Map()) }));

import { getInstitutionBySlug, getInstitutionTree } from "../institutions";
import { closeJurisdiction } from "../jurisdiction";

beforeEach(() => { vi.clearAllMocks(); });

describe("institution readers list Offices only", () => {
  it("getInstitutionBySlug leaves out seats and District Offices", async () => {
    prisma.institution.findUnique.mockResolvedValue({ slug: "lok-sabha", positions: [] });
    await getInstitutionBySlug("lok-sabha");
    expect(prisma.institution.findUnique.mock.calls[0][0].include.positions.where).toEqual({ seatNo: null, layer: { not: "DISTRICT" } });
  });

  it("getInstitutionTree leaves out seats and District Offices", async () => {
    prisma.institution.findMany.mockResolvedValue([]);
    await getInstitutionTree();
    expect(prisma.institution.findMany.mock.calls[0][0].include.positions.where).toEqual({ seatNo: null, layer: { not: "DISTRICT" } });
  });
});

describe("closeJurisdiction", () => {
  const validTo = new Date("2026-01-01");

  it("sets validTo on an open Jurisdiction", async () => {
    prisma.jurisdiction.findUnique.mockResolvedValue({ id: "j1", validFrom: null, validTo: null });
    await closeJurisdiction("PC-IN-KA-1", validTo);
    expect(prisma.jurisdiction.update).toHaveBeenCalledWith({ where: { code: "PC-IN-KA-1" }, data: { validTo } });
  });

  it("rejects an unknown code", async () => {
    prisma.jurisdiction.findUnique.mockResolvedValue(null);
    await expect(closeJurisdiction("X", validTo)).rejects.toThrow("Unknown Jurisdiction X");
    expect(prisma.jurisdiction.update).not.toHaveBeenCalled();
  });

  it("rejects a Jurisdiction that is already closed", async () => {
    prisma.jurisdiction.findUnique.mockResolvedValue({ id: "j1", validFrom: null, validTo: new Date("2020-01-01") });
    await expect(closeJurisdiction("IN-AP", validTo)).rejects.toThrow("already closed");
    expect(prisma.jurisdiction.update).not.toHaveBeenCalled();
  });

  it("rejects validTo before validFrom", async () => {
    prisma.jurisdiction.findUnique.mockResolvedValue({ id: "j1", validFrom: new Date("2027-01-01"), validTo: null });
    await expect(closeJurisdiction("IN-TS", validTo)).rejects.toThrow("before validFrom");
    expect(prisma.jurisdiction.update).not.toHaveBeenCalled();
  });
});
