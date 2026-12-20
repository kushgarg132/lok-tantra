import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Story 9.11: the /o page guard (AC 3).
const m = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api/coverage", () => ({ coverageGet: m.get }));
vi.mock("@/components/coverage/OfficeTemplate", () => ({ OfficeTemplate: () => null }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));

import OfficePage, { generateMetadata } from "../page";

const params = (id: string) => ({ params: Promise.resolve({ id }) });
beforeEach(() => { m.get.mockReset(); });
afterEach(() => { vi.unstubAllEnvs(); });

describe("/o/[id]", () => {
  it("looks up a Position id only", async () => {
    m.get.mockResolvedValue({ title: "President of India" });
    await OfficePage(params("cmabc123"));
    expect(m.get).toHaveBeenCalledWith("/api/views/office/cmabc123");
    m.get.mockClear();
    for (const id of ["..%2Fx", "a.b", "x".repeat(65)]) await expect(OfficePage(params(id))).rejects.toThrow("NOT_FOUND");
    expect(m.get).not.toHaveBeenCalled();
  });

  it("not found when the view is null (flag off without ADMIN, or unknown id)", async () => {
    m.get.mockResolvedValue(null);
    await expect(OfficePage(params("x"))).rejects.toThrow("NOT_FOUND");
  });

  it("metadata: noindex while the flag is off", async () => {
    m.get.mockResolvedValue({ title: "President of India" });
    expect((await generateMetadata(params("x"))).robots).toEqual({ index: false });
    vi.stubEnv("COVERAGE_PUBLIC", "true");
    expect(await generateMetadata(params("x"))).toMatchObject({ title: "President of India", robots: undefined });
  });
});
