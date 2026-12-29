import Link from "next/link";
import type { Guide as GuideData } from "@/data/guides";
import { link, PageHead, Section, SourceLine } from "@/components/power/Facts";
import { Button } from "@/components/ui/Button";
import { t } from "@/lib/i18n";
import { CopyLetter } from "./CopyLetter";
import { Questions } from "./Questions";

export function Guide({ guide: g }: { guide: GuideData }) {
  const facts = ([["guides.time", g.facts?.time], ["guides.cost", g.facts?.cost]] as const).filter(([, v]) => v);
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 font-body text-ink md:py-12">
      <Link href="/guides" className={`mb-3 inline-flex min-h-11 items-center ${link}`}>{t("guides.all")}</Link>
      <PageHead title={g.title} lead={g.lead}>
        {g.site && <Button href={g.site.url}>{t("guides.open", { site: g.site.label })}</Button>}
      </PageHead>
      <div className="mt-10 grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <ol className="m-0 list-none p-0">
          {g.steps.map((s, i) => (
            <li key={s.title} className="grid grid-cols-[2.5rem_1fr] border-t border-line-soft py-5 md:grid-cols-[4rem_1fr]">
              <span className="font-display text-2xl font-medium leading-7 tabular-nums text-accent">{i + 1}</span>{" "}
              <div>
                <h2 className="m-0 text-lg font-semibold leading-7">{s.title}</h2>{" "}
                <p className="m-0 mt-1 max-w-[62ch]">{s.text}</p>{" "}
                <SourceLine source={s.source} />
              </div>
            </li>
          ))}
        </ol>
        {facts.length > 0 && (
          <dl className="surface-clear -order-1 m-0 grid content-start gap-4 self-start rounded-card p-5 lg:order-none">
            {facts.map(([k, v]) => <div key={k}><dt className="text-sm font-semibold text-ink-muted">{t(k)}</dt>{" "}<dd className="m-0 mt-1">{v}</dd></div>)}
          </dl>
        )}
      </div>
      {g.template && (
        <Section id="letter" title={t("guides.letter")} lead={t("guides.letterLead")}>
          <div className="mt-6 max-w-[65ch]">
            <p className="surface-solid m-0 mb-4 whitespace-pre-wrap rounded-card p-5">{g.template}</p>
            <CopyLetter text={g.template} />
          </div>
        </Section>
      )}
      {g.questions && <Section id="questions" title={t("guides.questions")} lead={t("guides.questionsLead")}><Questions questions={g.questions} /></Section>}
    </div>
  );
}
