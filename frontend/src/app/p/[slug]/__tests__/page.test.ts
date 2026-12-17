import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Story 8.14 AC 2 and 6: the page guard, the canonical address and noindex while COVERAGE_PUBLIC is off.
const m = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api/coverage", () => ({ coverageGet: m.get }));
vi.mock("@/components/coverage/PersonTemplate", () => ({ PersonTemplate: () => null }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  permanentRedirect: (to: string) => { throw new Error(`308 ${to}`); },
}));

import PersonPage, { generateMetadata } from "../page";
import { middleware } from "@/middleware";

const person = { slug: "abc123-asha-verma", name: { value: "Asha Verma", provenance: null } };
const params = (slug: string) => ({ params: Promise.resolve({ slug }) });
beforeEach(() => { m.get.mockReset(); });
afterEach(() => { vi.unstubAllEnvs(); });

describe("/p/[slug]", () => {
  it("looks up the id part only, and never an id that is not one", async () => {
    m.get.mockResolvedValue(person);
    await PersonPage(params("abc123-asha-verma"));
    expect(m.get).toHaveBeenCalledWith("/api/views/person/abc123");
    m.get.mockClear();
    await expect(PersonPage(params("..%2Fadmin-x"))).rejects.toThrow("NOT_FOUND");
    expect(m.get).not.toHaveBeenCalled();
  });

  it("not found when the view is null (flag off and no ADMIN, or no such person)", async () => {
    m.get.mockResolvedValue(null);
    await expect(PersonPage(params("abc123-asha-verma"))).rejects.toThrow("NOT_FOUND");
  });

  it("a wrong or missing name part moves permanently to the canonical slug", async () => {
    m.get.mockResolvedValue(person);
    await expect(PersonPage(params("abc123"))).rejects.toThrow("308 /p/abc123-asha-verma");
    await expect(PersonPage(params("abc123-old-name"))).rejects.toThrow("308 /p/abc123-asha-verma");
  });

  it("metadata: noindex while the flag is off, indexable with a canonical once on", async () => {
    m.get.mockResolvedValue(person);
    expect((await generateMetadata(params("abc123-asha-verma"))).robots).toEqual({ index: false });
    m.get.mockResolvedValue(null);
    expect(await generateMetadata(params("abc123-x"))).toEqual({ robots: { index: false } });
    vi.stubEnv("COVERAGE_PUBLIC", "true");
    m.get.mockResolvedValue(person);
    expect(await generateMetadata(params("abc123-asha-verma"))).toMatchObject({ robots: undefined, alternates: { canonical: "/p/abc123-asha-verma" } });
  });
});

it("middleware: X-Robots-Tag noindex on coverage pages only while the flag is off", async () => {
  const tag = async (path: string) => (await middleware(new NextRequest(`https://x.test${path}`))).headers.get("x-robots-tag");
  expect([await tag("/p/abc123-x"), await tag("/place/IN-KL"), await tag("/parties")]).toEqual(["noindex", "noindex", null]);
  vi.stubEnv("COVERAGE_PUBLIC", "true");
  expect(await tag("/p/abc123-x")).toBeNull();
});
