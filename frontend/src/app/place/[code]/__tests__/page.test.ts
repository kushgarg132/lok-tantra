import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Story 8.15: the /place and /me page guards (AC 2, 5) and the /representatives switch (AC 4).
const m = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api/coverage", () => ({ coverageGet: m.get }));
vi.mock("@/lib/api/server", () => ({ apiGetOr: async (_p: string, empty: unknown) => empty, FACT_REVALIDATE: 600 }));
vi.mock("@/components/coverage/PlaceTemplate", () => ({ PlaceTemplate: () => null }));
vi.mock("@/components/coverage/PlacePicker", () => ({ PlacePicker: () => null }));
vi.mock("@/components/representatives/RepresentativeDiscovery", () => ({ RepresentativeDiscovery: () => null }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (to: string) => { throw new Error(`307 ${to}`); },
}));

import { todayInIndia } from "@shared/dates";
import PlacePage, { generateMetadata } from "../page";
import MePage from "@/app/me/page";
import RepresentativesPage from "@/app/representatives/page";
import { renderToStaticMarkup } from "react-dom/server";
import { hubActive, hubs } from "@/components/shell/hubs";

const params = (code: string, on?: string | string[]) => ({ params: Promise.resolve({ code }), searchParams: Promise.resolve({ on }) });
beforeEach(() => { m.get.mockReset(); });
afterEach(() => { vi.unstubAllEnvs(); });

describe("/place/[code]", () => {
  it("looks up a P7 code only", async () => {
    m.get.mockResolvedValue({ name: "Kerala" });
    await PlacePage(params("IN-KL"));
    expect(m.get).toHaveBeenCalledWith("/api/views/jurisdiction/IN-KL");
    m.get.mockClear();
    for (const code of ["in-kl", "..%2Fx", "IN_KL"]) await expect(PlacePage(params(code))).rejects.toThrow("NOT_FOUND");
    expect(m.get).not.toHaveBeenCalled();
  });

  it("not found when the view is null (flag off without ADMIN, or unknown code)", async () => {
    m.get.mockResolvedValue(null);
    await expect(PlacePage(params("IN-XX"))).rejects.toThrow("NOT_FOUND");
  });

  it("?on= (Story 9.12): a real past date is passed on; today, an impossible or a future date is today's page", async () => {
    m.get.mockResolvedValue({ name: "Kerala" });
    const props = async (on: string | string[]) => (await PlacePage(params("IN-KL", on))).props;
    expect(await props("2019-06-01")).toMatchObject({ on: "2019-06-01" });
    expect(m.get).toHaveBeenLastCalledWith("/api/views/jurisdiction/IN-KL?on=2019-06-01");
    expect(await props(["x", "2019-06-01"])).toMatchObject({ on: "2019-06-01" });
    for (const bad of ["2019-02-30", "9999-01-01", "soon", "2019-06-01&x=1"]) {
      expect(await props(bad), bad).toMatchObject({ on: undefined, badDate: true });
      expect(m.get).toHaveBeenLastCalledWith("/api/views/jurisdiction/IN-KL");
    }
    for (const none of ["", todayInIndia()]) expect(await props(none)).toMatchObject({ on: undefined, badDate: undefined });
  });

  it("metadata: noindex while the flag is off", async () => {
    m.get.mockResolvedValue({ name: "Kerala" });
    expect((await generateMetadata(params("IN-KL"))).robots).toEqual({ index: false });
    vi.stubEnv("COVERAGE_PUBLIC", "true");
    expect(await generateMetadata(params("IN-KL"))).toMatchObject({ title: "Kerala", robots: undefined });
  });
});

it("/me: not found without the India view; otherwise the picker", async () => {
  m.get.mockResolvedValue(null);
  await expect(MePage()).rejects.toThrow("NOT_FOUND");
  m.get.mockResolvedValue({ children: [{ code: "IN-KL", name: "Kerala", kind: "STATE" }] });
  const html = renderToStaticMarkup(await MePage());
  expect(m.get).toHaveBeenCalledWith("/api/views/jurisdiction/IN");
  expect(html).toContain('href="/place/IN-KL"'); // every State is a plain link, for when scripts do not run
});

it("/representatives stays until the flag is on, then goes to /me; the Me hub follows the flag", async () => {
  await expect(RepresentativesPage()).resolves.toBeTruthy();
  vi.stubEnv("COVERAGE_PUBLIC", "true");
  await expect(RepresentativesPage()).rejects.toThrow("307 /me");
  expect([hubs(false), hubs(true)].map((h) => h.find((x) => x.id === "me")!.href)).toEqual(["/representatives", "/me"]);
  const me = hubs(false).find((x) => x.id === "me")!;
  expect(["/me", "/place/IN-KL", "/representatives", "/p/x", "/"].map((p) => hubActive(me, p))).toEqual([true, true, true, false, false]);
});
