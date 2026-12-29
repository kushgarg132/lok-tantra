import Link from "next/link";
import type { OfficeId } from "@/data/office-cards";
import { focusRing, motionColors } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { powerHref } from "@/lib/power/power-model";

export interface HomeHolder { id: OfficeId; name: string; holder: string }

export function InOfficeToday({ holders }: { holders: HomeHolder[] }) {
  return (
    <section aria-labelledby="home-office" className="surface-clear rounded-card p-5">
      <h2 id="home-office" className="m-0 font-display text-2xl font-medium tracking-[-0.01em]">{t("home.office.title")}</h2>
      <ul className="m-0 mt-2 list-none p-0">
        {holders.map((h) => (
          <li key={h.id} className="border-t border-line first:border-0">
            <Link href={powerHref({ office: h.id, on: null })} className={`flex min-h-11 flex-wrap items-center justify-between gap-x-3 py-2 text-ink no-underline hover:underline ${motionColors} ${focusRing}`}>
              <span className="font-semibold">{h.holder}</span>
              <span className="text-sm text-ink-muted">{h.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
