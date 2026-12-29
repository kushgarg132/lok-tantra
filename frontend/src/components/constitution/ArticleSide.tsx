import Link from "next/link";
import type { ReactNode } from "react";
import type { ArticleRef, CaseNote, ConstitutionArticleView } from "@/types/views/constitution";
import { focusRing } from "@/components/ui/focus";
import { articleHref } from "@/lib/constitution/reader-model";
import { t } from "@/lib/i18n";

const link = `text-accent underline underline-offset-4 ${focusRing}`;
const ENDING: Partial<Record<Intl.LDMLPluralRule, string>> = { one: "st", two: "nd", few: "rd" };
const rules = new Intl.PluralRules("en", { type: "ordinal" });
/** "42nd Amendment, 1976" */
export const amendmentName = (a: { number: number; year: number }) => t("constitution.amendment", { nth: `${a.number}${ENDING[rules.select(a.number)] ?? "th"}`, year: a.year });

export const CaseText = ({ c }: { c: CaseNote }) => (
  <>
    <p className="m-0 font-semibold leading-6">{c.name}</p>
    <p className="m-0 text-sm text-ink-muted">{[c.year, c.citation].filter(Boolean).join(" · ")}</p>
    <p className="m-0 mt-1">{c.summary}</p>
  </>
);

export const ArticleLinks = ({ articles }: { articles: (ArticleRef | string)[] }) => (
  <ul className="m-0 flex list-none flex-wrap gap-x-4 p-0">
    {articles.map((a) => typeof a === "string" ? { number: a, title: "" } : a).map((a) => (
      <li key={a.number}><Link prefetch={false} href={articleHref(a.number)} title={a.title || undefined} className={`inline-flex min-h-11 items-center ${link}`}>{t("constitution.article", { number: a.number })}</Link></li>
    ))}
  </ul>
);

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-t border-line-soft py-5 first:border-t-0 first:pt-0"><h3 className="m-0 mb-2 text-lg font-semibold">{title}</h3>{children}</section>
);

/** What we hold about an Article: our explanation, amendments, cases and related Articles. Draws nothing it does not have. */
export function ArticleSide({ article: a }: { article: ConstitutionArticleView }) {
  if (!a.explanation && !a.amendments.length && !a.cases.length && !a.related.length) return null;
  return (
    <aside aria-label={t("constitution.about", { number: a.number })} className="mt-10 xl:mt-0">
      {a.explanation && <Block title={t("constitution.plain")}><p className="m-0 whitespace-pre-line">{a.explanation}</p><p className="m-0 mt-2 text-sm text-ink-muted">{t("constitution.plainNote")}</p></Block>}
      {a.cases.length > 0 && <Block title={t("constitution.cases")}><ul className="m-0 list-none space-y-4 p-0">{a.cases.map((c) => <li key={c.id}><CaseText c={c} /></li>)}</ul></Block>}
      {a.amendments.length > 0 && <Block title={t("constitution.amendments")}><ul className="m-0 list-none space-y-4 p-0">{a.amendments.map((x) => <li key={x.number}><p className="m-0 font-semibold">{amendmentName(x)}</p><p className="m-0 mt-1">{x.description}</p></li>)}</ul></Block>}
      {a.related.length > 0 && <Block title={t("constitution.related")}>
        <ul className="m-0 list-none p-0">{a.related.map((r) => <li key={r.number}><Link prefetch={false} href={articleHref(r.number)} className={`grid min-h-11 grid-cols-[3.25rem_minmax(0,1fr)] items-baseline py-2.5 leading-5 text-ink underline-offset-4 hover:underline ${focusRing}`}><span className="font-semibold tabular-nums">{r.number}</span><span>{r.title}</span></Link></li>)}</ul>
      </Block>}
    </aside>
  );
}
