import { NextRequest } from "next/server";
import { expect, it } from "vitest";
import { middleware } from "../middleware";

const visit = async (ip: string) => (await middleware(new NextRequest("http://localhost/", { headers: { "x-forwarded-for": ip } }))).status;

// One Home visit is 46 page requests: the page and the links it preloads. Mobile networks put many people behind one address.
it("serves 40 people who open Home from one address in a minute, and still stops a flood", async () => {
  for (let i = 0; i < 40 * 46; i++) expect(await visit("10.0.0.1")).toBe(200);
  let refused = false;
  for (let i = 0; i < 5000 && !refused; i++) refused = (await visit("10.0.0.1")) === 429;
  expect(refused).toBe(true);
  expect(await visit("10.0.0.2")).toBe(200);
});
