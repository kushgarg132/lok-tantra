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

describe("httpGet cookies (Story 10.12)", () => {
  it("keeps a session for the host it was opened on, and sends it nowhere else", async () => {
    const sent: [string, string | undefined][] = [];
    vi.stubGlobal("fetch", async (url: string, init: { headers: Record<string, string> }) => {
      if (url.endsWith("/robots.txt")) return new Response("", { status: 404 });
      sent.push([url, init.headers.Cookie]);
      if (url === "https://a.test/1") return new Response("", { status: 200, headers: [["set-cookie", "sid=x; path=/; HttpOnly"], ["set-cookie", "lang=en"]] });
      if (url === "https://a.test/2") return new Response(null, { status: 302, headers: { location: "https://b.test/x" } });
      return new Response("", { status: 200 });
    });
    const jar = new Map<string, string>();
    await httpGet("https://a.test/1", "*/*", false, jar); await httpGet("https://a.test/2", "*/*", false, jar); await httpGet("https://a.test/3");
    expect(sent).toEqual([["https://a.test/1", undefined], ["https://a.test/2", "sid=x; lang=en"], ["https://b.test/x", undefined], ["https://a.test/3", undefined]]);
  });
});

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

describe("httpGet binary (Story 5.11)", () => {
  it("returns the bytes, with an empty body", async () => {
    vi.stubGlobal("fetch", async (url: string) => url.endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), { status: 200, headers: { "content-type": "application/pdf" } }));
    const r = await httpGet("https://a.test/j.pdf", "application/pdf", true);
    expect(r).toMatchObject({ body: "", contentType: "application/pdf", status: 200 });
    expect(Array.from(r.bytes!)).toEqual([0x25, 0x50, 0x44, 0x46]);
  });

  it("stops a download past 20 MB while streaming, also without Content-Length", async () => {
    let sent = 0;
    const chunk = new Uint8Array(1024 * 1024);
    const body = new ReadableStream<Uint8Array>({ pull(c) { if (sent++ < 25) c.enqueue(chunk); else c.close(); } });
    vi.stubGlobal("fetch", async (url: string) => url.endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response(body, { status: 200 }));
    await expect(httpGet("https://a.test/big.pdf", "application/pdf", true)).rejects.toThrow(/over/);
    expect(sent).toBeLessThan(25); // cancelled before the end
  });
});

describe("httpGet review fixes", () => {
  const stub = (routes: Record<string, () => Response>) => vi.stubGlobal("fetch", async (url: string, init: { headers: Record<string, string>; redirect?: string }) => {
    calls.push({ url, at: now, ua: init.headers["User-Agent"] });
    return (routes[url] ?? (() => (url.endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response("{}", { status: 200 }))))();
  });

  it("re-checks robots.txt and the host gap on every redirect hop, and caps the hops", async () => {
    stub({
      "https://a.test/1": () => new Response(null, { status: 301, headers: { location: "https://b.test/private/x" } }),
      "https://b.test/robots.txt": () => new Response("User-agent: *\nDisallow: /private", { status: 200 }),
      "https://a.test/2": () => new Response(null, { status: 302, headers: { location: "/3" } }),
      "https://a.test/loop": () => new Response(null, { status: 302, headers: { location: "/loop" } }),
    });
    await expect(httpGet("https://a.test/1")).rejects.toBeInstanceOf(RobotsDisallowedError);
    expect(data().map((c) => c.url)).toEqual(["https://a.test/1"]); // nothing fetched on b
    calls.length = 0;
    await expect(httpGet("https://a.test/2")).resolves.toMatchObject({ status: 200 });
    const hops = data().map((c) => c.at);
    expect(hops[1] - hops[0]).toBeGreaterThanOrEqual(1000);
    await expect(httpGet("https://a.test/loop")).rejects.toThrow(/more than 5 redirects/);
  });

  it("reads robots.txt once per origin, at most 512 KB of it", async () => {
    stub({ "https://a.test/robots.txt": () => new Response("User-agent: *\n#" + "x".repeat(600 * 1024) + "\nDisallow: /", { status: 200 }) });
    await expect(httpGet("https://a.test/1")).resolves.toBeTruthy(); // the Disallow past the cap is not read
    await httpGet("http://a.test/1");
    expect(calls.filter((c) => c.url.endsWith("/robots.txt")).map((c) => c.url)).toEqual(["https://a.test/robots.txt", "http://a.test/robots.txt"]);
  });

  it("drops an old Crawl-delay when robots.txt is reloaded without one", async () => {
    let body = "User-agent: *\nCrawl-delay: 5";
    stub({ "https://a.test/robots.txt": () => new Response(body, { status: 200 }) });
    await httpGet("https://a.test/1");
    now += 25 * 3600_000; body = "User-agent: *";
    await httpGet("https://a.test/2"); await httpGet("https://a.test/3");
    const [, last2, last3] = data().map((c) => c.at);
    expect(last3 - last2).toBe(1000);
  });

  it("reads Retry-After as an HTTP-date too", async () => {
    stub({ "https://a.test/1": () => new Response("", { status: 503, headers: { "retry-after": new Date(now + 30_000).toUTCString() } }) });
    await expect(httpGet("https://a.test/1")).rejects.toMatchObject({ httpStatus: 503, retryAfterSec: 30 });
  });
});

describe("robots parsing", () => {
  it("an empty or partial User-agent is not ours; same-agent groups merge", () => {
    const r = parseRobots("User-agent:\nDisallow: /\n\nUser-agent: updater\nDisallow: /\n\nUser-agent: *\nDisallow: /a\n\nUser-agent: *\nDisallow: /b");
    expect(robotsAllows(r.rules, "/c")).toBe(true);
    expect(robotsAllows(r.rules, "/a")).toBe(false);
    expect(robotsAllows(r.rules, "/b")).toBe(false);
  });

  it("prefers our token's group, honours $ and wildcards", () => {
    const r = parseRobots("User-agent: *\nDisallow: /\n\nUser-agent: LokTantraUpdater\nDisallow: /*.pdf$\nCrawl-delay: 2");
    expect(r.delayMs).toBe(2000);
    expect(robotsAllows(r.rules, "/a/b.pdf")).toBe(false);
    expect(robotsAllows(r.rules, "/a/b.pdf?x")).toBe(true);
    expect(robotsAllows(r.rules, "/page")).toBe(true);
  });
});
