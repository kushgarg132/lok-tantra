import { createHash } from "crypto";
import { prisma } from "@/lib/db";
import type { RawDoc } from "./types";

export const hashDoc = (doc: RawDoc) => createHash("sha256").update(doc.bytes ?? doc.body).digest("hex");

export type ChangedDoc = RawDoc & { prevItems: number | null };

/** Docs whose content hash differs from the stored SourceSnapshot (new docs included), with the item count stored for each. */
export async function changedDocs(source: string, docs: RawDoc[]): Promise<ChangedDoc[]> {
  if (docs.length === 0) return [];
  const snaps = await prisma.sourceSnapshot.findMany({
    where: { source, key: { in: docs.map((d) => d.key) } }, select: { key: true, contentHash: true, itemCount: true },
  });
  const known = new Map(snaps.map((s) => [s.key, s]));
  return docs.filter((d) => known.get(d.key)?.contentHash !== hashDoc(d)).map((d) => ({ ...d, prevItems: known.get(d.key)?.itemCount ?? null }));
}

/** Called only after the run's proposals are stored, so a crash re-parses next time. `items`: valid items per doc key. */
export async function saveSnapshots(source: string, docs: RawDoc[], fetchedAt: Date, items: Map<string, number> = new Map()): Promise<void> {
  await prisma.$transaction(docs.map((d) => {
    const data = { url: d.url, contentHash: hashDoc(d), itemCount: items.get(d.key) ?? null, fetchedAt };
    return prisma.sourceSnapshot.upsert({ where: { source_key: { source, key: d.key } }, create: { source, key: d.key, ...data }, update: data });
  }));
}

const MAX_BYTES = 20 * 1024 * 1024;
const ROBOTS_MAX_BYTES = 512 * 1024;
const MIN_GAP_MS = 1000;
const MAX_GAP_MS = 30_000;
const ROBOTS_TTL_MS = 24 * 3600_000;
const ROBOTS_FAIL_TTL_MS = 5 * 60_000;
/** Project name and URL only (no personal data). */
export const USER_AGENT = "LokTantraUpdater/1.0 (+https://loktantra.161.118.167.148.nip.io)";
const UA_TOKEN = "loktantraupdater";

/** Tests replace the clock; production never touches it. */
export const clock = { now: () => Date.now(), sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) };

export class RobotsDisallowedError extends Error {
  constructor(readonly url: string, reason = "disallowed by robots.txt") { super(`GET ${url}: ${reason}`); this.name = "RobotsDisallowedError"; }
}

interface HostState { tail: Promise<void>; last: number; gap: number }
interface Robots { rules: { allow: boolean; path: string }[]; delayMs: number; expires: number }
const hosts = new Map<string, HostState>();
const robotsCache = new Map<string, Robots>();
const robotsPending = new Map<string, Promise<Robots>>();

export function resetFetchState() { hosts.clear(); robotsCache.clear(); robotsPending.clear(); }

/** Queues callers per host: each request starts at least `gap` ms after the previous one started. */
function gate(host: string): Promise<void> {
  const h = hosts.get(host) ?? { tail: Promise.resolve(), last: -Infinity, gap: MIN_GAP_MS };
  hosts.set(host, h);
  const turn = h.tail.then(async () => {
    const wait = h.last + h.gap - clock.now();
    if (wait > 0) await clock.sleep(wait);
    h.last = clock.now();
  });
  h.tail = turn.catch(() => {});
  return turn;
}

const MAX_REDIRECTS = 5;

/** One gated request. `follow` only for robots.txt (RFC 9309 asks to follow); data requests redirect by hand through httpGet. */
async function rawGet(url: string, accept: string, follow = false, cookies?: Map<string, string>) {
  await gate(new URL(url).host);
  const cookie = Array.from(cookies ?? [], ([k, v]) => `${k}=${v}`).join("; ");
  return fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: accept, ...(cookie ? { Cookie: cookie } : {}) }, redirect: follow ? "follow" : "manual", signal: AbortSignal.timeout(30_000) });
}

/** Reads at most `max` bytes of the body, then stops the download. */
async function readCapped(res: Response, max: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let n = 0;
  while (n < max) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); n += value.length;
  }
  await reader.cancel().catch(() => {});
  return Buffer.concat(chunks).subarray(0, max).toString("utf8");
}

/** The whole body, or null (download stopped) once it passes `max` bytes. */
async function readBytesCapped(res: Response, max: number): Promise<Uint8Array | null> {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Uint8Array(Buffer.concat(chunks));
    n += value.length;
    if (n > max) { await reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
}

/** Longest-match Allow/Disallow for our token, else `*`; only the directives we honour. */
export function parseRobots(text: string): Pick<Robots, "rules" | "delayMs"> {
  const groups: { agents: string[]; rules: Robots["rules"]; delay: number }[] = [];
  let cur: (typeof groups)[number] | null = null, inAgents = false;
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.replace(/#.*/, "").match(/^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*$/);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2];
    if (k === "user-agent") {
      if (!inAgents) { cur = { agents: [], rules: [], delay: 0 }; groups.push(cur); }
      cur!.agents.push(v.toLowerCase()); inAgents = true; continue;
    }
    inAgents = false;
    if (!cur) continue;
    if (k === "allow" || k === "disallow") { if (v) cur.rules.push({ allow: k === "allow", path: v }); } // empty Disallow = allow all
    else if (k === "crawl-delay") cur.delay = Math.max(0, Number(v) || 0);
  }
  // RFC 9309: our product token exactly (case-insensitive), else `*`; groups naming the same agent are merged.
  const ours = groups.filter((x) => x.agents.includes(UA_TOKEN));
  const picked = ours.length ? ours : groups.filter((x) => x.agents.includes("*"));
  return { rules: picked.flatMap((g) => g.rules), delayMs: Math.min(MAX_GAP_MS, Math.max(0, ...picked.map((g) => g.delay)) * 1000) };
}

const rulePattern = (path: string) => new RegExp("^" + path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));

export function robotsAllows(rules: Robots["rules"], pathAndQuery: string): boolean {
  let best: { allow: boolean; len: number } | null = null;
  for (const r of rules) {
    if (rulePattern(r.path).test(pathAndQuery) && (!best || r.path.length > best.len || (r.path.length === best.len && r.allow))) best = { allow: r.allow, len: r.path.length };
  }
  return best?.allow ?? true;
}

/** robots.txt once per origin, cached 24 h: 404/410 allow all; 401/403 and errors (cached 5 min) disallow all. */
function robotsFor(u: URL): Promise<Robots> {
  const hit = robotsCache.get(u.origin);
  if (hit && hit.expires > clock.now()) return Promise.resolve(hit);
  let p = robotsPending.get(u.origin); // concurrent first callers share one fetch
  if (!p) { p = loadRobots(u).finally(() => robotsPending.delete(u.origin)); robotsPending.set(u.origin, p); }
  return p;
}

async function loadRobots(u: URL): Promise<Robots> {
  const set = (r: Omit<Robots, "expires">, ttl: number) => {
    const h = hosts.get(u.host);
    if (h) h.gap = Math.max(MIN_GAP_MS, r.delayMs); // every load resets the gap, so an old Crawl-delay does not linger
    const v = { ...r, expires: clock.now() + ttl }; robotsCache.set(u.origin, v); return v;
  };
  try {
    const res = await rawGet(`${u.origin}/robots.txt`, "text/plain", true);
    if (res.status === 404 || res.status === 410) return set({ rules: [], delayMs: 0 }, ROBOTS_TTL_MS);
    if (!res.ok) return set({ rules: [{ allow: false, path: "/" }], delayMs: 0 }, res.status === 401 || res.status === 403 ? ROBOTS_TTL_MS : ROBOTS_FAIL_TTL_MS);
    return set(parseRobots(await readCapped(res, ROBOTS_MAX_BYTES)), ROBOTS_TTL_MS);
  } catch {
    return set({ rules: [{ allow: false, path: "/" }], delayMs: 0 }, ROBOTS_FAIL_TTL_MS);
  }
}

/**
 * Documented public query APIs that robots.txt (written for crawlers) disallows. Each entry is a decision with its reason;
 * rate limit and User-Agent still apply. Add one only with the owner's sign-off.
 */
export const ROBOTS_API_EXCEPTIONS: { host: string; path: string; reason: string }[] = [
  {
    host: "query.wikidata.org", path: "/sparql",
    // Owner decision 2026-12-16 (Story 8.7): no robots-allowed Wikidata route answers "who held office X" (/w/, /api/,
    // /wiki/Special: are all disallowed; only the 100+ GB dumps are allowed).
    reason: "Wikidata Query Service, Wikimedia's documented public SPARQL API for programmatic clients (User-Agent policy honoured)",
  },
];
const robotsException = (u: URL) => ROBOTS_API_EXCEPTIONS.some((e) => e.host === u.host && u.pathname === e.path);

/** Retry-After as seconds or an HTTP-date, in seconds from now. */
function retryAfter(h: string | null): number | undefined {
  if (!h?.trim()) return undefined;
  const n = Number(h);
  if (Number.isFinite(n)) return Math.max(0, n);
  const t = Date.parse(h);
  return Number.isNaN(t) ? undefined : Math.max(0, Math.ceil((t - clock.now()) / 1000));
}

/** The only way adapters reach the network: robots.txt honoured (except ROBOTS_API_EXCEPTIONS) on every redirect hop, 1 request/s per host, identifying User-Agent, 30 s timeout, 20 MB cap, throws on non-2xx.
 * `cookies`: a session kept between calls to one host (NeVA answers its language switch and member list only within one). It is sent to, and filled by, the host of `url` only. */
export async function httpGet(url: string, accept = "*/*", binary = false, cookies?: Map<string, string>): Promise<RawDoc & { status: number }> {
  let target = url, res: Response;
  for (let hop = 0; ; hop++) { // each redirect hop is checked against its own robots.txt and gated on its own host
    const u = new URL(target);
    const robots = await robotsFor(u);
    if (!robotsException(u) && !robotsAllows(robots.rules, u.pathname + u.search)) throw new RobotsDisallowedError(target);
    const jar = u.host === new URL(url).host ? cookies : undefined;
    res = await rawGet(target, accept, false, jar);
    if (jar) for (const c of res.headers.getSetCookie()) { const [pair] = c.split(";"), at = pair.indexOf("="); if (at > 0) jar.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim()); }
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!loc) break;
    if (hop >= MAX_REDIRECTS) throw new Error(`GET ${url}: more than ${MAX_REDIRECTS} redirects`);
    target = new URL(loc, target).toString();
  }
  if (!res.ok) {
    const retryAfterSec = retryAfter(res.headers.get("retry-after"));
    throw Object.assign(new Error(`GET ${url} failed: HTTP ${res.status}${retryAfterSec !== undefined ? ` (retry-after ${retryAfterSec}s)` : ""}`), { httpStatus: res.status, retryAfterSec });
  }
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error(`GET ${url}: body over ${MAX_BYTES} bytes`);
  if (binary) { // a PDF (Story 5.11): bytes, body ""; the cap holds while streaming, also without Content-Length
    const bytes = await readBytesCapped(res, MAX_BYTES);
    if (!bytes) throw new Error(`GET ${url}: body over ${MAX_BYTES} bytes`);
    return { key: url, url, body: "", bytes, contentType: res.headers.get("content-type") ?? "", status: res.status };
  }
  const body = await res.text();
  if (body.length > MAX_BYTES) throw new Error(`GET ${url}: body over ${MAX_BYTES} bytes`);
  return { key: url, url, body, contentType: res.headers.get("content-type") ?? "", status: res.status };
}
