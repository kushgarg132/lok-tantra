import { ViewTransition } from "react";
import { BASES, LINK_LABELS } from "@/data/hierarchy-links";
import type { HierarchyNode } from "@/types/views/hierarchy";
import { PersonPhoto } from "@/components/ui/PersonPhoto";
import { focusRing } from "@/components/ui/focus";
import { safeHref } from "@/components/coverage/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { longDate } from "@/lib/power/power-model";
import { hierarchyHref } from "@/lib/power/hierarchy-model";

const noName = (node: HierarchyNode) => t(node.withheld ? "hierarchy.withheld" : "power.noRecord");
const belowText = (count: number) => t("hierarchy.below", { count });

/** One card per person on the page, so the browser can move it from its old place to its new one. */
const Moves = ({ id, children }: { id: string; children: React.ReactNode }) => (
  <ViewTransition name={`person-${id.replace(/\W/g, "-")}`} default="none" share="person" update="person">{children}</ViewTransition>
);

/** A person above or below: one button. An office without a holder on record shows the office first. */
export function HierarchyCard({ node, below, onSelect }: { node: HierarchyNode; below: number; onSelect: () => void }) {
  return (
    <Moves id={node.id}>
      <button type="button" data-node={node.id} onClick={onSelect}
        className={cn("surface-solid flex h-full w-full cursor-pointer items-start gap-3 rounded-card p-3 text-start transition-transform duration-(--dur-move) ease-(--ease-standard) hover:-translate-y-0.5", focusRing)}>
        <PersonPhoto name={node.name ?? ""} photo={node.photo} size="md" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold leading-5">{node.name ?? node.office}<span className="sr-only">, </span></span>
          <span className="mt-0.5 block text-sm leading-5 text-ink-muted">{node.name ? node.office : noName(node)}</span>
          {below > 0 && <span className="mt-0.5 block text-sm font-semibold leading-5 text-accent"><span className="sr-only">, </span>{belowText(below)}</span>}
          {node.place?.code.startsWith("IN-") && <span className="mt-0.5 block text-sm font-semibold leading-5 text-accent"><span className="sr-only">, </span>{t("hierarchy.stateHint")}</span>}
          {node.ministries.length > 0 && <span className="mt-1 line-clamp-2 text-sm leading-5"><span className="sr-only">, </span>{node.ministries.join("; ")}</span>}
        </span>
      </button>
    </Moves>
  );
}

const link = `text-accent underline underline-offset-4 ${focusRing}`;

/** A State opens its own chart at its head; a District opens its page. */
const placeLink = ({ code, name }: { code: string; name: string }) =>
  code.startsWith("IN-") ? { href: hierarchyHref({ chart: "state", code, at: "governor" }), label: t("hierarchy.openState", { name }) }
    : { href: `/place/${code}`, label: t("hierarchy.openDistrict", { name }) };

/** The person in the middle, with the reason and the source for each line above. */
export function HierarchyCentre({ node, above, nodes, profile, headingRef, onSelect }: {
  node: HierarchyNode; above: string | null; nodes: HierarchyNode[]; profile: boolean; headingRef: React.Ref<HTMLHeadingElement>; onSelect: (id: string) => void;
}) {
  const others = node.up.filter((u) => u.id !== above);
  const line = node.up.find((u) => u.id === above);
  const place = node.place && placeLink(node.place);
  return (
    <Moves id={node.id}>
      <article className="surface-solid mx-auto flex w-full max-w-[640px] flex-col gap-5 rounded-card p-5 outline-solid outline-[3px] outline-accent sm:flex-row sm:p-6">
        <PersonPhoto name={node.name ?? ""} photo={node.photo} size="lg" />
        <div className="min-w-0 flex-1">
          <h2 ref={headingRef} tabIndex={-1} className="m-0 font-display text-2xl font-medium leading-tight tracking-[-0.02em] outline-none md:text-[28px]">{node.name ?? node.office}</h2>
          <p className="m-0 mt-1 text-lg leading-6">{node.name ? node.office : noName(node)}</p>
          {node.ministries.length > 0 && (
            <ul className="m-0 mt-3 list-none p-0">{node.ministries.map((m) => <li key={m} className="border-t border-line-soft py-1.5 first:border-t-0">{m}</li>)}</ul>
          )}
          {node.since && (
            <p className="m-0 mt-2 text-sm text-ink-muted">
              {t("power.panel.since", { date: longDate(node.since) })}
              {node.sourceUrl && <> · <a href={safeHref(node.sourceUrl)} className={`inline-flex min-h-11 items-center ${link}`}>{t("power.panel.source")}</a></>}
            </p>
          )}
          {line && (
            <div className="mt-1 border-t border-line-soft pt-3 text-sm text-ink-muted">
              <p className="m-0">{LINK_LABELS[line.link]}: “{BASES[line.basis].quote}”</p>
              <a href={BASES[line.basis].url} className={`inline-flex min-h-11 items-center ${link}`}>{BASES[line.basis].label}</a>
            </div>
          )}
          {others.map((u) => {
            const other = nodes.find((x) => x.id === u.id);
            return other && (
              <p key={u.id} className="m-0 text-sm">
                {t("hierarchy.alsoUnder")} <button type="button" onClick={() => onSelect(u.id)} className={`min-h-11 cursor-pointer font-semibold ${link}`}>{other.name ?? other.office}</button> <span className="text-ink-muted">({LINK_LABELS[u.link]})</span>
              </p>
            );
          })}
          {place && <a href={place.href} className={`mt-1 flex min-h-11 items-center font-semibold ${link}`}>{place.label}</a>}
          {profile && node.slug && <a href={`/p/${node.slug}`} className={`mt-1 inline-flex min-h-11 items-center font-semibold ${link}`}>{t("hierarchy.profile")}</a>}
        </div>
      </article>
    </Moves>
  );
}
