import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/server", async (real) => ({ ...(await real<object>()), apiGetSoon: get }));
import ActsPage from "@/app/constitution/acts/page";

const order = async (acts: object) => {
  get.mockImplementation(async (path: string) => (path.includes("acts") ? acts : { bills: [] }));
  return Array.from(renderToStaticMarkup(await ActsPage()).matchAll(/<h2 id="(\w+)"/g), (m) => m[1]);
};
it("puts the Bills first while no Act is stored", async () => {
  expect(await order({ acts: [], total: 0 })).toEqual(["bills", "acts"]);
  expect(await order({ acts: [{ id: "a", title: "The X Act", enactedOn: "2026-01-01", summary: null, source: null }], total: 1 })).toEqual(["acts", "bills"]);
});
