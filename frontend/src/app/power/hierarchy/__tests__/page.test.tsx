import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HierarchyNode, HierarchyView } from "@/types/views/hierarchy";

const api = vi.hoisted(() => ({ soon: vi.fn(), coverage: vi.fn() }));
let search = "";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search), notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/api/server", () => ({ apiGetSoon: api.soon, FACT_REVALIDATE: 360 }));
vi.mock("@/lib/api/coverage", () => ({ coverageGet: api.coverage }));
import HierarchyPage, { generateMetadata } from "../page";

const n = (id: string, name: string, office: string, up: HierarchyNode["up"] = []): HierarchyNode => ({ id, name, office, ministries: [], slug: null, photo: null, since: null, sourceUrl: null, up });
const cji = n("supreme-court", "Surya Kant", "Chief Justice of India");
const hc = n("hc.delhi", "D. K. Upadhyaya", "Chief Justice of the High Court of Delhi", [{ id: "supreme-court", link: "appeals", basis: "appeals" }]);
const judge = n("t9", "Judge One", "Judge of the High Court of Delhi", [{ id: "hc.delhi", link: "same-court", basis: "high-court" }]);
const chart = (kind: HierarchyView["chart"], title: string, nodes: HierarchyNode[]): HierarchyView => ({ chart: kind, title, nodes });
const states = Array.from({ length: 36 }, (_, i) => ({ code: `IN-${String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))}`, name: `State ${i}`, kind: "STATE" }));
const tn = chart("state", "State 0", [n("president", "Droupadi Murmu", "President of India"), n("chief-minister", "C M", "Chief Minister", [{ id: "president", link: "appointed-president", basis: "chief-minister-IN-DL" }])]);

let admin = false;
beforeEach(() => {
  admin = false;
  vi.clearAllMocks();
  api.soon.mockImplementation(async (path: string) => (path.endsWith("courts") ? chart("courts", "Courts", [cji, hc]) : chart("union", "Union government", [n("president", "Droupadi Murmu", "President of India")])));
  api.coverage.mockImplementation(async (path: string) => {
    if (!admin && process.env.COVERAGE_PUBLIC !== "true") return null;
    if (path.endsWith("/jurisdiction/IN")) return { children: states };
    if (path.endsWith("chart=courts")) return chart("courts", "Courts", [cji, hc, judge]);
    if (path.endsWith("chart=india")) return chart("india", "All India", [n("president", "Droupadi Murmu", "President of India")]);
    return path.endsWith("/state/IN-AA") ? tn : null;
  });
});
afterEach(() => { vi.unstubAllEnvs(); });
const props = (q: string) => { search = q; return { searchParams: Promise.resolve(Object.fromEntries(new URLSearchParams(q))) }; };
const page = async (q = "") => renderToStaticMarkup(await HierarchyPage(props(q)));
const tabs = (h: string) => /<nav aria-label="Charts"[^>]*>.*?<\/nav>/.exec(h)![0].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

describe("before launch", () => {
  it("a visitor gets the Union and Courts charts, no States tab, no judges, and a 404 for a State", async () => {
    expect(tabs(await page())).toBe("Union government Courts");
    const courts = await page("chart=courts&at=hc.delhi");
    expect(courts).not.toContain("Judge One");
    expect(tabs(courts)).toBe("Union government Courts");
    await expect(page("chart=state&code=IN-AA")).rejects.toThrow("NOT_FOUND");
    await expect(page("chart=state")).rejects.toThrow("NOT_FOUND");
    await expect(page("chart=india")).rejects.toThrow("NOT_FOUND");
  });
  it("never asks for the shared Union page as the visitor", async () => {
    await page();
    expect(api.coverage).not.toHaveBeenCalled();
  });
  it("an admin sees the judges and the States", async () => {
    admin = true;
    const courts = await page("chart=courts&at=hc.delhi");
    expect(courts).toContain("Judge One");
    expect(tabs(courts)).toBe("All India Courts States");
    expect(tabs(await page("chart=india"))).toBe("All India Courts States");
    const list = await page("chart=state");
    expect(list.match(/href="\/power\/hierarchy\?chart=state&amp;code=IN-/g)).toHaveLength(36);
    expect(list).not.toMatch(/missing|not available|could not/i);
    const state = await page("chart=state&code=IN-AA&at=chief-minister");
    expect(state).toContain("State 0");
    expect(state).toContain("Its ministers are not on our record yet");
    await expect(page("chart=state&code=IN-ZZ")).rejects.toThrow("NOT_FOUND");
    api.coverage.mockRejectedValue(new Error("answered 400")); // the backend refuses a malformed code; it is still a wrong address
    for (const code of ["tn", "IN-TN-1", "%2e%2e"]) await expect(page(`chart=state&code=${code}`)).rejects.toThrow("NOT_FOUND");
  });
  it("keeps State charts out of search engines", async () => {
    expect((await generateMetadata(props("chart=state&code=IN-AA"))).robots).toEqual({ index: false });
    expect((await generateMetadata(props(""))).robots).toBeUndefined();
  });
  it("a failing backend is a message, not an error page", async () => {
    api.soon.mockResolvedValue(null);
    api.coverage.mockRejectedValue(new Error("down"));
    expect(await page("chart=courts")).toContain("could not be loaded");
    expect(await page("chart=state&code=IN-AA")).toContain("could not be loaded");
  });
});

it("after launch everybody has the States tab", async () => {
  vi.stubEnv("COVERAGE_PUBLIC", "true");
  expect(tabs(await page())).toBe("All India Courts States");
  expect(await page("chart=state&code=IN-AA")).toContain("State 0");
});
