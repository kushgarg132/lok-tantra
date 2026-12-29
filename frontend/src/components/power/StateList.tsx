import Link from "next/link";
import { hierarchyHref } from "@/lib/power/hierarchy-model";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { HierarchyHead } from "./PowerTabs";

/** The 36 States and Union Territories, each a link to its chart. `undefined`: the list could not be loaded. */
export function StateList({ states }: { states: { code: string; name: string }[] | undefined }) {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 font-body md:py-12">
      <HierarchyHead chart="state" states />
      {!states ? <p role="alert" className="surface-solid m-0 mt-6 rounded-card px-4 py-3">{t("hierarchy.failed")} <a href="/power" className={`inline-flex min-h-11 items-center text-accent underline underline-offset-4 ${focusRing}`}>{t("hierarchy.toBoard")}</a></p> : (
        <section aria-labelledby="states" className="mt-8">
          <h2 id="states" className="m-0 font-display text-xl font-medium tracking-[-0.01em]">{t("hierarchy.pickState")}</h2>
          <ul className="surface-solid m-0 mt-4 grid list-none gap-x-6 rounded-card p-4 sm:grid-cols-2 lg:grid-cols-3">
            {states.map((s) => <li key={s.code}><Link prefetch={false} href={hierarchyHref({ chart: "state", code: s.code })} className={`flex min-h-11 items-center text-ink underline-offset-4 hover:underline ${focusRing}`}>{s.name}</Link></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
