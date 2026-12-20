import { afterEach, describe, expect, it, vi } from "vitest";
import { loadReport } from "../reports";

// Story 13.5 AC 2: the status page reads GET /api/reports/:token, uncached, and only for a well-formed token.
const TOKEN = "a".repeat(43);
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
afterEach(() => { fetchMock.mockReset(); });

describe("loadReport", () => {
  it("never calls the backend for a malformed token", async () => {
    for (const t of ["short", `${TOKEN}x`, `${"a".repeat(42)}/`, "../admin" + "a".repeat(35)]) expect(await loadReport(t)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns the status, unknown as null, and throws on a backend failure", async () => {
    const status = { ref: "Tenure.startDate#t1", status: "open", createdAt: "2026-12-20T05:00:00.000Z" };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(status), { status: 200 }));
    expect(await loadReport(TOKEN)).toEqual(status);
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`/api/reports/${TOKEN}$`)), expect.objectContaining({ cache: "no-store" }));
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 404 }));
    expect(await loadReport(TOKEN)).toBeNull();
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    await expect(loadReport(TOKEN)).rejects.toThrow("500");
  });
});
