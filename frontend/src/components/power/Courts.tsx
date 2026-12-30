import Link from "next/link";
import { COURT_AREAS, COURT_STEPS, SUPREME_COURT, WRITS } from "@/data/courts";
import type { CourtsView } from "@/types/views/courts";
import { t } from "@/lib/i18n";
import { Ladder, link, PageHead, Section, SourceLine, Step } from "./Facts";
import { Chief, HighCourtFinder } from "./HighCourtFinder";
import { PowerTabs } from "./PowerTabs";

export function Courts({ view }: { view: CourtsView | null }) {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 font-body text-ink md:py-12">
      <PageHead title={t("courts.title")} lead={t("courts.lead")}><PowerTabs current="courts" /></PageHead>

      <div className="grid gap-x-16 lg:grid-cols-2">
      <Section id="steps" title={t("courts.steps")} lead={t("courts.stepsLead")}>
        <Ladder>
          {COURT_STEPS.map((s) => (
            <Step key={s.id} title={s.title}>
              <p className="m-0 mt-1 max-w-[65ch]">{s.hears}</p>
              <p className="m-0 mt-1 max-w-[65ch] text-ink-muted">{s.appealTo ? <>{t("courts.appealTo")}: {s.appealTo}</> : t("courts.last")}</p>
              <SourceLine source={s.source} />
            </Step>
          ))}
        </Ladder>
      </Section>
      <Section id="writs" title={t("courts.writs")} lead={t("courts.writsLead")}>
        <dl className="m-0 mt-6">
          {WRITS.map((w) => (
            <div key={w.name} className="grid gap-x-6 gap-y-1 border-t border-line-soft py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:grid-cols-1">
              <dt className="text-lg font-semibold leading-6">{w.name}</dt>
              <dd className="m-0"><strong className="font-semibold">{w.meaning}.</strong> {w.use}{w.source.url !== WRITS[0].source.url && <SourceLine source={w.source} />}</dd>
            </div>
          ))}
        </dl>
        <SourceLine source={WRITS[0].source} />
      </Section>
      </div>

      <Section id="high-courts" title={t("courts.high")} lead={t("courts.highLead")}>
        {view
          ? <div className="surface-solid mt-6 grid items-center gap-x-6 gap-y-3 rounded-card p-5 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,0.8fr)]">
              <h3 className="m-0 text-lg font-semibold leading-6">{t("courts.supreme")}</h3>
              <Chief chief={view.supreme} office={t("courts.chiefIndia")} />
              <p className="m-0 tabular-nums">{t("courts.posts", { count: SUPREME_COURT.strength })}</p>
            </div>
          : <p role="alert" className="surface-solid m-0 mt-6 rounded-card px-4 py-3">{t("courts.failed")}</p>}
        <HighCourtFinder high={view?.high ?? null} />
        <p className="m-0 mt-6 max-w-[65ch] text-sm text-ink-muted">{t("courts.gapNote")} {t("courts.postsNote")}</p>
        <SourceLine source={SUPREME_COURT.source} />
        <SourceLine source={COURT_AREAS} />
      </Section>

      <nav aria-label={t("courts.more")} className="mt-14 flex flex-wrap gap-x-8">
        <Link href="/power/hierarchy?chart=courts" className={`inline-flex min-h-11 items-center ${link}`}>{t("courts.toChart")}</Link>
        <Link href="/constitution?show=cases" className={`inline-flex min-h-11 items-center ${link}`}>{t("courts.toCases")}</Link>
      </nav>
    </div>
  );
}
