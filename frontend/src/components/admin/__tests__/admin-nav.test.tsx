import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { hasScene } from "@/components/shell/Scene";

let path = "/admin";
vi.mock("next/navigation", () => ({ usePathname: () => path }));
import { AdminNav } from "../AdminNav";
import { AuditLogTable } from "../AuditLog";
import { FlagTable } from "../ModerationQueue";

const PAGES = ["/admin", "/admin/moderation", "/admin/updates", "/admin/imports", "/admin/suppressions", "/admin/audit-samples", "/admin/gaps", "/admin/observability"];
const files = ["src/components/admin", "src/app/admin"].flatMap((d) => readdirSync(d, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx") && !f.includes("__tests__")).map((f) => join(d, f)));

describe("admin menu", () => {
  it("lists the eight admin pages and marks the one that is open", () => {
    for (const p of PAGES) {
      path = p;
      const html = renderToStaticMarkup(<AdminNav />);
      expect(Array.from(html.matchAll(/href="([^"]+)"/g), (m) => m[1])).toEqual(PAGES);
      expect(/<a[^>]*aria-current="page"[^>]*>/.exec(html)![0]).toContain(`href="${p}"`);
      expect(html.match(/aria-current/g)).toHaveLength(1);
    }
  });
  it("has no picture behind it", () => { for (const p of PAGES) expect(hasScene(p)).toBe(false); });
});

describe("admin source", () => {
  it.each(files)("%s: no old colour, no emoji, no request whose refusal is lost", (f) => {
    const s = readFileSync(f, "utf8");
    expect(s.match(/\b(slate|saffron|navy|chakra|orange|amber|emerald|sky|violet|rose|teal|red|blue)-\d{2,3}/g)).toBeNull();
    expect(s.match(/[\uD83C-\uD83E\u2600-\u27BF\u2B00-\u2BFF\u25A0-\u25FF]/g)).toBeNull();
    expect(s).not.toMatch(/(?<![\w.])fetch\(/); // apiFetch throws on a refusal; fetch() does not
    expect(s).not.toMatch(/catch \{\}/);
  });
});

it("a flag keeps the reviewer's note and shows the error when the decision was refused", () => {
  const flag = { id: "f1", contentType: "answer", contentId: "c1", reason: "OUTDATED", details: null, status: "PENDING" as const, contentSnippet: null, ipAddress: null, createdAt: "2026-12-01T00:00:00Z", user: null };
  const html = renderToStaticMarkup(<FlagTable flags={[flag]} selected="f1" note="my long note" working={false} error="Not allowed" onSelect={() => {}} onNote={() => {}} onResolve={() => {}} />);
  expect(html).toContain('value="my long note"');
  expect(html).toMatch(/role="alert"[^>]*>Not allowed/);
  expect(html).toMatch(/<button[^>]*aria-expanded="true"[^>]*>[^]*?answer/);
});

it("the audit log says what each entry was", () => {
  const html = renderToStaticMarkup(<AuditLogTable logs={[{ id: "1", action: "merge", resource: "person", resourceId: "abcdefghij", result: "blocked", createdAt: new Date().toISOString(), user: null }]} />);
  expect(html).toContain("person:abcdefgh");
  expect(html).toContain("blocked");
  expect(html).toContain("Anonymous");
});
