import { LADDERS, SERVICES, type Rung } from "@/data/administration";
import type { HierarchyView } from "@/types/views/hierarchy";
import { t } from "@/lib/i18n";
import { Ladder, link, PageHead, Section, SourceLine, Step } from "./Facts";
import { PowerTabs } from "./PowerTabs";

export interface Ministry { name: string; minister: string | null; helpers: string[] }

const RANK = [/^Prime Minister/, /Cabinet Minister/, /Independent Charge/];
/**
 * Every ministry on the chart. The highest-ranked minister who holds it heads it; the others help.
 * shortcut: the chart does not say if Independent Charge covers this ministry, so without its Cabinet Minister on record
 * a helper with Independent Charge elsewhere would be shown as its head. Add the charge to the view if that happens.
 */
export function ministriesOf(view: HierarchyView): Ministry[] {
  const pm = view.nodes.find((n) => n.id === "pm");
  const rank = (office: string) => { const i = RANK.findIndex((r) => r.test(office)); return i < 0 ? RANK.length : i; };
  const names = Array.from(new Set(view.nodes.flatMap((n) => n.ministries))).filter((m) => !m.startsWith("All ")); // the Prime Minister's other duties
  return names.sort((a, b) => a.localeCompare(b, "en")).map((name) => {
    const holders = view.nodes.filter((n) => n.ministries.includes(name) || (n === pm && name === "Prime Minister's Office"))
      .sort((a, b) => rank(a.office) - rank(b.office));
    const head = holders[0] && rank(holders[0].office) < RANK.length ? holders[0] : null;
    return { name, minister: head?.name ?? null, helpers: holders.filter((h) => h !== head && h.name).map((h) => h.name!) };
  });
}

/** One source line when every step rests on the same one. */
const Rungs = ({ rungs }: { rungs: Rung[] }) => {
  const shared = rungs.every((r) => r.source.label === rungs[0].source.label);
  return (
    <>
      <Ladder>
        {rungs.map((r) => <Step key={r.title} title={r.title}><p className="m-0 mt-1 max-w-[65ch]">{r.does}</p>{!shared && <SourceLine source={r.source} />}</Step>)}
      </Ladder>
      {shared && <div className="mt-5"><SourceLine source={rungs[0].source} /></div>}
    </>
  );
};

export function Administration({ view }: { view: HierarchyView | null }) {
  const ministries = view && ministriesOf(view);
  const list = view?.nodes.find((n) => n.id === "pm")?.sourceUrl;
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 font-body text-ink md:py-12">
      <PageHead title={t("administration.title")} lead={t("administration.lead")}><PowerTabs current="administration" /></PageHead>

      <div className="grid gap-x-16 lg:grid-cols-2">
      <Section id="ministry" title={t("administration.union")} lead={t("administration.unionLead")}><Rungs rungs={LADDERS.union} /></Section>
      <Section id="district" title={t("administration.district")} lead={t("administration.districtLead")}>
        <Rungs rungs={LADDERS.state} />
        <p className="m-0 mt-6 max-w-[65ch] text-sm text-ink-muted">{t("administration.districtNote")}</p>
      </Section>
      </div>

      <Section id="services" title={t("administration.services")} lead={t("administration.servicesLead")}>
        <ul className="m-0 mt-6 list-none p-0">
          {SERVICES.map((s) => (
            <li key={s.short} className="border-t border-line-soft py-3"><h3 className="m-0 text-lg font-semibold leading-6">{s.name} ({s.short})</h3><SourceLine source={s.source} /></li>
          ))}
        </ul>
      </Section>

      {ministries ? (
        <Section id="ministries" title={t("administration.ministries")} lead={t("administration.ministriesLead", { count: ministries.length })}>
          <ul className="m-0 mt-6 list-none p-0">
            {ministries.map((m) => (
              <li key={m.name} className="grid gap-x-6 gap-y-1 border-t border-line-soft py-3 md:grid-cols-2">
                <h3 className="m-0 text-base font-semibold leading-6">{m.name}</h3>
                <div>
                  <p className={m.minister ? "m-0" : "m-0 text-ink-muted"}>{m.minister ?? t("administration.noMinister")}</p>
                  {m.helpers.length > 0 && <p className="m-0 text-sm text-ink-muted">{t("administration.with", { names: m.helpers.join(", ") })}</p>}
                </div>
              </li>
            ))}
          </ul>
          {list && <a href={list} className={`mt-4 inline-flex min-h-11 items-center text-sm ${link}`}>{t("administration.list")}</a>}
        </Section>
      ) : <p role="alert" className="surface-solid m-0 mt-16 rounded-card px-4 py-3">{t("administration.failed")}</p>}
    </div>
  );
}
