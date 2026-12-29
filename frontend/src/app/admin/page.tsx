import Link from "next/link";
import { AdminPage } from "@/components/admin/AdminPage";
import { ADMIN_PAGES } from "@/components/admin/pages";
import { h2, link, panel } from "@/components/admin/ui";
import { focusRing } from "@/components/ui/focus";

export const metadata = { title: "Admin" };

/** Answers of the backend itself, opened in a new tab. */
const TOOLS = [
  { href: "/api/admin/coverage", title: "Coverage", desc: "Share of offices with a sourced current holder, per layer, tier and state (JSON)." },
  { href: "/api/admin/queues", title: "Bull Board", desc: "View, retry and remove single jobs of a queue." },
  { href: "/api/admin/observability/diagnostics", title: "System diagnostics", desc: "One check of Redis, PostgreSQL, Elasticsearch, the queues and data freshness (JSON)." },
  { href: "/api/search/index", title: "Search index", desc: "State of the Elasticsearch index. POST with the bearer token rebuilds it." },
];

const ENDPOINTS = [
  "GET /api/admin/coverage: coverage report (?institution=lok-sabha&seats=true)", "GET /api/admin/observability: dashboard snapshot", "GET /api/admin/observability/diagnostics: system checks",
  "POST /api/admin/observability/recovery: requeue or drain", "GET /api/moderation/queue: pending flags (requires MODERATOR)", "PATCH /api/moderation/queue: resolve a flag", "POST /api/moderation/flag: submit a flag (any user)",
  "GET /api/admin/audit: query the audit log (requires ADMIN)", "GET /api/admin/updates: review queue (view=review or applied); /runs: held runs", "POST /api/admin/updates/:id/approve, reject, candidate, undo: review actions",
  "POST /api/admin/updates/runs/:runId/approve, reject: held run actions", "GET /api/admin/audit-samples: accuracy audit samples; PATCH /:id: record a verdict", "POST /api/admin/imports: import a source file (GET lists import runs)", "GET /api/sources/verify?url=: verify a source",
];

export default function Page() {
  return (
    <AdminPage title="Admin" lead="Tools to check, correct and watch what LokTantra shows.">
      <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {ADMIN_PAGES.map((p) => (
          <li key={p.href} className="flex">
            <Link href={p.href} className={`${panel} group flex-1 text-ink no-underline ${focusRing}`}>
              <span className="block text-lg font-semibold underline-offset-4 group-hover:underline">{p.title}</span>
              <span className="mt-1 block text-ink-muted">{p.desc}</span>
            </Link>
          </li>
        ))}
      </ul>
      <section aria-labelledby="tools">
        <h2 id="tools" className={h2}>Straight from the backend</h2>
        <ul className="m-0 mt-2 list-none p-0">
          {TOOLS.map((x) => (
            <li key={x.href} className="grid gap-x-6 border-t border-line-soft py-2 first:border-t-0 sm:grid-cols-[14rem_minmax(0,1fr)] sm:items-center">
              <a href={x.href} target="_blank" rel="noreferrer" className={`inline-flex min-h-11 items-center ${link}`}>{x.title}<span className="sr-only"> (opens a new tab)</span></a>
              <span className="text-ink-muted">{x.desc}</span>
            </li>
          ))}
        </ul>
        <details className="mt-4">
          <summary className={`min-h-11 cursor-pointer content-center text-ink-muted ${focusRing}`}>All API endpoints</summary>
          <ul className="m-0 list-none p-0 text-sm text-ink-muted">{ENDPOINTS.map((e) => <li key={e} className="break-words py-1">{e}</li>)}</ul>
        </details>
      </section>
    </AdminPage>
  );
}
