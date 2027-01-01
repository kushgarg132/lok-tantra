"use client";

import { useSearchParams } from "next/navigation";
import { Fragment, useLayoutEffect, useMemo, useRef } from "react";
import { LINK_LABELS } from "@/data/hierarchy-links";
import type { HierarchyView } from "@/types/views/hierarchy";
import { chainOf, findPeople, hierarchyHref, parseAt, underOf } from "@/lib/power/hierarchy-model";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { FindBox } from "./FindBox";
import { HierarchyCard, HierarchyCentre } from "./HierarchyCard";
import { HierarchyHead } from "./PowerTabs";

const Line = ({ label }: { label?: string }) => (
  <div className="flex flex-col items-center">
    <span aria-hidden className="h-4 w-0.5 bg-line" />
    {label && <><span className="rounded-full bg-accent px-3 py-1.5 text-center text-[13px] font-semibold leading-4 text-accent-ink">{label}</span><span aria-hidden className="h-4 w-0.5 bg-line" /></>}
  </div>
);

/** One person in the middle, the chain to the top above, the people directly below. The address holds who is in the middle. */
export function HierarchyChart({ view, chart, profiles, states = false }: { view: HierarchyView | null; chart: HierarchyView["chart"]; profiles: boolean; states?: boolean }) {
  const params = useSearchParams();
  const nodes = useMemo(() => view?.nodes ?? [], [view]);
  const { at, via, notice } = useMemo(() => parseAt(Object.fromEntries(params ?? []), nodes), [params, nodes]);
  const code = params?.get("code");
  const chain = chainOf(nodes, at, via);
  const above = chain.at(-1)?.id ?? null;
  const groups = underOf(nodes, at).map((g) => ({ ...g, nodes: g.nodes.filter((n) => !chain.includes(n)) })).filter((g) => g.nodes.length);
  const below = useMemo(() => {
    const count = new Map<string, number>();
    for (const n of nodes) for (const u of n.up) count.set(u.id, (count.get(u.id) ?? 0) + 1);
    return count;
  }, [nodes]);
  const node = nodes.find((n) => n.id === at);

  // pushState: Back returns to the person before. Next keeps useSearchParams in step, inside a transition.
  const go = (to: string, from?: string | null) => window.history.pushState(null, "", hierarchyHref({ chart, code, at: to, via: from }));

  // After a move, not on arrival: the reader's place is the person now in the middle.
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(at);
  useLayoutEffect(() => {
    if (shown.current === at) return;
    shown.current = at;
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest("article")?.scrollIntoView({ block: "center" });
  }, [at]);

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 font-body md:py-12">
      <HierarchyHead chart={chart} states={states}>
        {node && (
          <div className="w-full sm:max-w-xs lg:ms-auto">
            <FindBox label={t("hierarchy.search")} empty={(query) => t("hierarchy.searchEmpty", { query })} onSelect={(id) => go(id)}
              find={(q) => findPeople(q, nodes).map((n) => ({ id: n.id, title: n.name ?? n.office, sub: [n.name && n.office, n.ministries.join("; ")].filter(Boolean).join(", ") || null }))} />
          </div>
        )}
      </HierarchyHead>
      {chart === "state" && view && (
        <p className="m-0 mt-6 text-lg font-semibold">{view.title} <a href={hierarchyHref({ chart })} className={`ms-3 inline-flex min-h-11 items-center text-base font-normal text-accent underline underline-offset-4 ${focusRing}`}>{t("hierarchy.otherState")}</a></p>
      )}
      {view?.districtsGated && <p className="m-0 mt-2 max-w-[60ch] text-ink-muted">{t("hierarchy.districtsGated")}</p>}
      {notice && <p role="status" className="surface-solid m-0 mt-4 rounded-card px-4 py-3">{t("hierarchy.unknown")}</p>}
      {!node ? (
        <p role="alert" className="surface-solid m-0 mt-6 rounded-card px-4 py-3">
          {t("hierarchy.failed")} <a href="/power" className={`inline-flex min-h-11 items-center text-accent underline underline-offset-4 ${focusRing}`}>{t("hierarchy.toBoard")}</a>
        </p>
      ) : (
        <div className="mt-8">
          <p role="status" className="sr-only">{t("hierarchy.selected", { name: node.name ?? node.office, above: chain.length, below: below.get(at) ?? 0 })}</p>
          {chain.map((n, i) => {
            const next = chain[i + 1] ?? node;
            return (
              <Fragment key={n.id}>
                <div className="mx-auto max-w-[360px]"><HierarchyCard node={n} below={below.get(n.id) ?? 0} onSelect={() => go(n.id, chain[i - 1]?.id)} /></div>
                <Line label={LINK_LABELS[next.up.find((u) => u.id === n.id)!.link]} />
              </Fragment>
            );
          })}
          <HierarchyCentre node={node} above={above} nodes={nodes} profile={profiles} headingRef={heading} onSelect={(id) => go(id)} />
          {groups.map((g) => (
            <section key={g.link} aria-labelledby={`under-${g.link}`} className="mt-8">
              <h3 id={`under-${g.link}`} className="m-0 font-display text-xl font-medium tracking-[-0.01em]">{LINK_LABELS[g.link]} <span className="tabular-nums text-ink-muted">{g.nodes.length}</span></h3>
              <ul className="m-0 mt-4 grid list-none gap-3 p-0 md:grid-cols-3 xl:grid-cols-4">
                {g.nodes.map((n) => <li key={n.id}><HierarchyCard node={n} below={below.get(n.id) ?? 0} onSelect={() => go(n.id, at)} /></li>)}
              </ul>
            </section>
          ))}
          {!groups.length && <p className="m-0 mt-6 text-center text-ink-muted">{t(chart === "state" && at === "chief-minister" ? "hierarchy.noMinisters" : "hierarchy.nobody")}</p>}
        </div>
      )}
    </div>
  );
}
