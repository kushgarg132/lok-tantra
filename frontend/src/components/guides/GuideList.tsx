import Link from "next/link";
import type { Guide } from "@/data/guides";
import { PageHead } from "@/components/power/Facts";
import { focusRing, motionColors } from "@/components/ui/focus";
import { t } from "@/lib/i18n";

/** The guides by what they are for: the things to do come first and larger. */
export function GuideList({ guides }: { guides: Guide[] }) {
  const group = (kind: Guide["kind"]) => (
    <section aria-labelledby={`guides-${kind}`}>
      <h2 id={`guides-${kind}`} className="m-0 font-display text-2xl font-medium tracking-[-0.02em] md:text-3xl">{t(`guides.${kind}`)}</h2>
      <ul className="m-0 mt-4 list-none p-0">
        {guides.filter((g) => g.kind === kind).map((g) => (
          <li key={g.slug} className="border-t border-line-soft">
            {/* No preloading: 16 links would spend a tenth of the page limit of everybody on the same connection. */}
            <Link href={`/guides/${g.slug}`} prefetch={false} className={`group block py-4 text-ink no-underline ${motionColors} ${focusRing}`}>
              <span className={`block font-semibold text-accent underline-offset-4 group-hover:underline ${kind === "do" ? "text-xl" : "text-lg"}`}>{g.title}</span>
              <span className="mt-1 block max-w-[60ch]">{g.lead}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 font-body text-ink md:py-12">
      <PageHead title={t("guides.title")} lead={t("guides.lead")}>{null}</PageHead>
      <div className="mt-6 grid gap-x-16 gap-y-14 lg:grid-cols-[1.2fr_1fr]">
        {group("do")}
        <div className="grid content-start gap-14">{group("how")}{group("lesson")}</div>
      </div>
    </div>
  );
}
