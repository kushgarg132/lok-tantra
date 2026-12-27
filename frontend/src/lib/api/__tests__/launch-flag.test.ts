import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { COVERAGE_PAGES } from "@shared/flags";

// Story 13.10 AC 2: what the COVERAGE_PUBLIC flag changes, per request. noindex for /p, /o and /place pages and the nav
// href are also checked beside those pages.
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (to: string) => { throw new Error(`307 ${to}`); } }));
vi.mock("@/lib/api/coverage", () => ({ coverageGet: async () => null }));
vi.mock("@/lib/api/server", () => ({ apiGetOr: async () => ({ states: [] }), FACT_REVALIDATE: 360 }));
vi.mock("@/components/representatives/RepresentativeDiscovery", () => ({ RepresentativeDiscovery: () => null }));
vi.mock("@/components/coverage/GroupTemplate", () => ({ GroupTemplate: () => null }));

import { middleware } from "@/middleware";
import RepresentativesPage from "@/app/representatives/page";
import { generateMetadata as meMetadata } from "@/app/me/page";
import { generateMetadata as groupMetadata } from "@/app/groups/[kind]/[id]/page";

const headers = async (path: string) => (await middleware(new NextRequest(`https://x.test${path}`))).headers;
const robots = async () => [
  meMetadata().robots,
  (await groupMetadata({ params: Promise.resolve({ kind: "council", id: "IN" }), searchParams: Promise.resolve({}) })).robots,
];

afterEach(() => { vi.unstubAllEnvs(); });

describe("COVERAGE_PUBLIC", () => {
  // "/o/a.b": a "." must not slip past the middleware's static-file skip.
  const paths = [...COVERAGE_PAGES.map((p) => `/${p}/x`), "/o/a.b", "/me"];

  it("off: every coverage page is noindex and private, no-store, whatever next.config chose at build", async () => {
    for (const path of paths) {
      const h = await headers(path);
      expect([h.get("x-robots-tag"), h.get("cache-control")], path).toEqual(["noindex", "private, no-store"]);
    }
    expect(await robots()).toEqual([{ index: false }, { index: false }]);
    await expect(RepresentativesPage()).resolves.toBeTruthy();
  });

  it("on: no noindex, the build's cache rule stands, /representatives redirects to /me", async () => {
    vi.stubEnv("COVERAGE_PUBLIC", "true");
    for (const path of paths) {
      const h = await headers(path);
      expect([h.get("x-robots-tag"), h.get("cache-control")], path).toEqual([null, null]);
    }
    expect(await robots()).toEqual([undefined, undefined]);
    await expect(RepresentativesPage()).rejects.toThrow("307 /me");
  });

  it("other pages get neither header", async () => {
    for (const path of ["/", "/parties", "/representatives", "/coverage"]) {
      const h = await headers(path);
      expect([h.get("x-robots-tag"), h.get("cache-control")], path).toEqual([null, null]);
    }
  });
});
