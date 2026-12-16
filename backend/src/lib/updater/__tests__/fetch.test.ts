import { describe, it, expect, vi, beforeEach } from "vitest";
import { clock, httpGet, resetFetchState, robotsAllows, parseRobots, RobotsDisallowedError, USER_AGENT } from "../fetch";

let now = 0;
const calls: { url: string; at: number; ua: string }[] = [];
let robots: { status: number; body?: string } = { status: 404 };

beforeEach(() => {
  now = 0; calls.length = 0; robots = { status: 404 }; resetFetchState();
  clock.now = () => now;
  clock.sleep = async (ms) => { now += ms; };
  vi.stubGlobal("fetch", async (url: string, init: { headers: Record<string, string> }) => {
    calls.push({ url, at: now, ua: init.headers["User-Agent"] });
    if (url.endsWith("/robots.txt")) return new Response(robots.body ?? "", { status: robots.status });
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  });
});

const data = () => calls.filter((c) => !c.url.endsWith("/robots.txt"));

describe("httpGet politeness", () => {
  it("spaces requests to one host by 1 s, robots.txt included, and fetches robots once", async () => {
    await httpGet("https://a.test/1"); await httpGet("https://a.test/2"); await httpGet("https://a.test/3");
    expect(calls.map((c) => c.at)).toEqual([0, 1000, 2000, 3000]);
    expect(calls.filter((c) => c.url.endsWith("/robots.txt"))).toHaveLength(1);
  });

  it("does not delay a different host", async () => {
    await httpGet("https://a.test/1"); await httpGet("https://b.test/1");
    const b = calls.filter((c) => c.url.startsWith("https://b.test")).map((c) => c.at);
    expect(b).toEqual([1000, 2000]); // robots right after a's request (no wait for a's gap), then b's own 1 s
  });

  it("queues concurrent callers in order", async () => {
    await Promise.all(["1", "2", "3"].map((n) => httpGet(`https://a.test/${n}`)));
    expect(data().map((c) => c.url)).toEqual(["https://a.test/1", "https://a.test/2", "https://a.test/3"]);
    expect(data().map((c) => c.at)).toEqual([1000, 2000, 3000]);
  });

  it("sends the identifying User-Agent on both requests, with no personal data", async () => {
    await httpGet("https://a.test/1");
    expect(calls.map((c) => c.ua)).toEqual([USER_AGENT, USER_AGENT]);
    expect(USER_AGENT).toMatch(/^LokTantraUpdater\/\d[\d.]* \(\+https:\/\/[^@\s]+\)$/);
  });

  it("a disallowed path throws before the data request; a 404 robots allows", async () => {
    robots = { status: 200, body: "User-agent: *\nDisallow: /private\nAllow: /private/ok" };
    await expect(httpGet("https://a.test/private/x")).rejects.toBeInstanceOf(RobotsDisallowedError);
    expect(data()).toHaveLength(0);
    await expect(httpGet("https://a.test/private/ok")).resolves.toBeTruthy();
    resetFetchState(); robots = { status: 404 };
    await expect(httpGet("https://a.test/private/x")).resolves.toBeTruthy();
  });

  it("only the listed API exception bypasses a robots disallow, and it is still rate limited", async () => {
    robots = { status: 200, body: "User-agent: *\nDisallow: /sparql\nDisallow: /bigdata" };
    await expect(httpGet("https://query.wikidata.org/sparql?query=x")).resolves.toBeTruthy();
    await expect(httpGet("https://query.wikidata.org/bigdata/x")).rejects.toBeInstanceOf(RobotsDisallowedError);
    await expect(httpGet("https://other.test/sparql")).rejects.toBeInstanceOf(RobotsDisallowedError);
    expect(data().map((c) => c.at)).toEqual([1000]);
  });

  it("fails closed on a robots 5xx", async () => {
    robots = { status: 503 };
    await expect(httpGet("https://a.test/1")).rejects.toBeInstanceOf(RobotsDisallowedError);
  });

  it("Crawl-delay widens the gap", async () => {
    robots = { status: 200, body: "User-agent: *\nCrawl-delay: 5" };
    await httpGet("https://a.test/1"); await httpGet("https://a.test/2");
    expect(data().map((c) => c.at)).toEqual([5000, 10000]);
  });

  it("non-2xx throws with httpStatus and Retry-After", async () => {
    vi.stubGlobal("fetch", async (url: string) => url.endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response("", { status: 429, headers: { "retry-after": "7" } }));
    await expect(httpGet("https://a.test/1")).rejects.toMatchObject({ httpStatus: 429, retryAfterSec: 7 });
  });
});

describe("robots parsing", () => {
  it("prefers our token's group, honours $ and wildcards", () => {
    const r = parseRobots("User-agent: *\nDisallow: /\n\nUser-agent: LokTantraUpdater\nDisallow: /*.pdf$\nCrawl-delay: 2");
    expect(r.delayMs).toBe(2000);
    expect(robotsAllows(r.rules, "/a/b.pdf")).toBe(false);
    expect(robotsAllows(r.rules, "/a/b.pdf?x")).toBe(true);
    expect(robotsAllows(r.rules, "/page")).toBe(true);
  });
});
