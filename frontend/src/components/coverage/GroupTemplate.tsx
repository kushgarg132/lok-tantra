import Link from "next/link";
import type { GroupSort, GroupSortKey, GroupView } from "@/types/views/group";
import { Button } from "@/components/ui/Button";
import { focusRing, labelCaps } from "@/components/ui/focus";
import { page, title } from "@/components/ui/page";
import { t, type MessageKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { GroupTable } from "./GroupTable";

/** Longest time in office, highest figure first; names from A. A second press turns it round. */
const FIRST: Record<GroupSortKey, GroupSort> = { name: "name", party: "party", constituency: "constituency", tenure: "-tenure", assets: "-assets", attendance: "-attendance" };
const turned = (s: GroupSort) => (s.startsWith("-") ? s.slice(1) : `-${s}`) as GroupSort;

/** Sort and page live in the URL (UX-DR29): plain links, so a view can be shared and works without scripts. */
export function groupHref(g: Pick<GroupView, "kind" | "id">, sort: GroupSort | null, offset = 0): string {
  const q = new URLSearchParams({ ...(sort ? { sort } : {}), ...(offset ? { offset: String(offset) } : {}) }).toString();
  return `/groups/${g.kind}/${g.id}${q ? `?${q}` : ""}`;
}

export function GroupTemplate({ group: g }: { group: GroupView }) {
  // The default order is one of the buttons too: by name, or by State. Only rank needs its own.
  const current: GroupSort | null = g.sort ?? (g.order === "name" ? "name" : g.order === "place" ? "constituency" : null);
  const active = current?.replace("-", "");
  const chip = (on: boolean) => cn(`inline-flex min-h-11 items-center rounded-full border px-4 text-sm text-ink no-underline hover:bg-chip ${focusRing}`, on ? "border-accent" : "border-line");
  const missing = (["assets", "attendance"] as const).filter((k) => !g.sortKeys.includes(k) && g.kind !== "offices");
  return (
    <article className={page}>
      <h1 className={`max-w-[24ch] ${title}`}>{g.title}</h1>
      <p className="m-0 mt-3 text-lg">{g.held === g.total || g.kind === "council" ? t("group.count", { n: g.held }) : t("group.onRecord", { held: g.held, total: g.total })}{g.missing.length > 0 && ` ${t("group.missing", { offices: g.missing.join("; ") })}`}</p>
      <nav aria-label={t("group.sortBy")} className="mt-8">
        <p className={`m-0 mb-2 text-ink-muted ${labelCaps}`}>{t("group.sortBy")}</p>
        <div className="flex flex-wrap gap-2">
          {g.order === "protocol" && <Link prefetch={false} href={groupHref(g, null)} aria-current={current ? undefined : "true"} className={chip(!current)}>{t("group.order.protocol")}</Link>}
          {g.sortKeys.map((k) => {
            const on = active === k;
            return (
              <Link prefetch={false} key={k} href={groupHref(g, on ? turned(current!) : FIRST[k])} aria-current={on ? "true" : undefined} className={chip(on)}>
                {t((k === "constituency" && g.kind === "offices" ? "group.col.state" : `group.sort.${k}`) as MessageKey)}
                {on && <span className="ml-1 text-ink-muted">({t(`group.dir.${k === "name" || k === "party" || k === "constituency" ? "text" : k === "tenure" ? "time" : "number"}.${current!.startsWith("-") ? "desc" : "asc"}` as MessageKey)})</span>}
              </Link>
            );
          })}
        </div>
      </nav>
      <p className="m-0 my-4 text-sm text-ink-muted">
        {g.sort ? t("group.sorted") : t(`group.orderNote.${g.order}` as MessageKey)}
        {missing.map((k) => ` ${t(`group.none.${k}` as MessageKey)}`).join("")}
      </p>
      {/* A plain link: next/link would fetch the file ahead of a click. */}
      <p className="m-0 mb-4"><a href={`/api/groups/${g.kind}/${g.id}.csv${g.sort ? `?sort=${g.sort}` : ""}`} download className={`inline-flex min-h-11 items-center text-sm text-accent underline underline-offset-4 ${focusRing}`}>{t("group.csv")}</a></p>
      {g.data.length ? <GroupTable kind={g.kind} rows={g.data} sortKeys={g.sortKeys} sort={g.sort} caption={g.title} /> : <p className="m-0">{t("group.pastEnd")}</p>}
      {(g.offset > 0 || g.offset + g.limit < g.total) && (
        <nav aria-label={t("group.pages")} className="mt-6 flex flex-wrap items-center gap-3">
          {g.offset > 0 && <Button variant="secondary" href={groupHref(g, g.sort, Math.max(0, Math.min(g.offset, g.total) - g.limit))}>{t("group.previous")}</Button>}
          {g.data.length > 0 && <p className="m-0 text-sm tabular-nums">{t("group.range", { from: g.offset + 1, to: g.offset + g.data.length, total: g.total })}</p>}
          {g.offset + g.limit < g.total && <Button variant="secondary" href={groupHref(g, g.sort, g.offset + g.limit)}>{t("group.next")}</Button>}
        </nav>
      )}
    </article>
  );
}
