import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ArticleRef, ConstitutionArticleView, ConstitutionView } from "@/types/views/constitution";
import { DOCTRINES_DATA } from "@/data/constitution/doctrines-data";
import { AMENDMENT_107_URL, CONSTITUTION_URL, PREAMBLE, TEXT_NOTES } from "@/data/constitution/source";
import { Chip } from "@/components/ui/Chip";
import { focusRing } from "@/components/ui/focus";
import { articleHref, LISTS, neighbours, paragraphs, START, type ListId, type ReaderAt } from "@/lib/constitution/reader-model";
import { t, type MessageKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { amendmentName, ArticleLinks, ArticleSide, CaseText } from "./ArticleSide";

const AMENDMENTS_MADE = 107; // up to December 2026
const LIST_PARTS: Partial<Record<ListId, string[]>> = { rights: ["III"], duties: ["IV", "IVA"] };
const h2 = "m-0 text-balance font-display text-2xl font-medium leading-[1.2] tracking-[-0.02em] md:text-[32px]";

const listParts = (view: ConstitutionView, id: ListId) => view.parts.filter((p) => LIST_PARTS[id]?.includes(p.number));
const inForce = (view: ConstitutionView, id: ListId) => listParts(view, id).flatMap((p) => p.articles).filter((a) => !a.repealed).length;

function Filters({ view, show }: { view: ConstitutionView; show: ListId | null }) {
  const count: Record<ListId, number> = { rights: inForce(view, "rights"), duties: inForce(view, "duties"), amendments: view.amendments.length, cases: view.cases.length, doctrines: DOCTRINES_DATA.length };
  return (
    <nav aria-label={t("constitution.lists")} className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
      <ul className="m-0 flex w-max list-none gap-2 p-0 py-1 md:w-auto md:flex-wrap">
        {LISTS.map((id) => (
          <li key={id}>
            <Link prefetch={false} href={`/constitution?show=${id}`} aria-current={show === id ? "page" : undefined}
              className={cn("inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-[15px] no-underline", focusRing, show === id ? "border-accent bg-accent text-accent-ink" : "border-line text-ink hover:bg-chip")}>
              {t(`constitution.list.${id}` as MessageKey)} <span className={cn("tabular-nums", show !== id && "text-ink-muted")}>{count[id]}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export const Official = () => (
  <p className="m-0 mt-8 text-sm text-ink-muted">{t("constitution.edition")} <a href={CONSTITUTION_URL} className={`inline-flex min-h-11 items-center text-accent underline underline-offset-4 ${focusRing}`}>{t("constitution.official")}</a></p>
);

export function Text({ text }: { text: string }) {
  return (
    <div className="mt-6 flex max-w-[65ch] flex-col gap-3 text-lg leading-[1.7]">
      {paragraphs(text).map((p, i) => (
        <p key={i} className={cn("m-0", p.mark && "flex gap-3", p.omitted && "text-ink-muted")} style={p.depth ? { paddingInlineStart: `${p.depth * 1.5}rem` } : undefined}>
          {p.mark && <span className="min-w-8 shrink-0 tabular-nums">{p.mark}</span>}
          <span className="min-w-0">{p.text}</span>
        </p>
      ))}
    </div>
  );
}

function Turn({ to, next }: { to: ArticleRef | null; next?: boolean }) {
  if (!to) return <span />;
  const Arrow = next ? ArrowRight : ArrowLeft;
  return (
    <Link prefetch={false} rel={next ? "next" : "prev"} href={articleHref(to.number)} className={cn("surface-solid flex min-h-11 items-center gap-3 rounded-card px-4 py-3 text-ink no-underline hover:underline", next && "flex-row-reverse text-end", focusRing)}>
      <Arrow aria-hidden className="size-4 shrink-0 text-ink-muted" />
      <span className="min-w-0"><span className="block text-sm text-ink-muted">{t(next ? "constitution.next" : "constitution.previous")}</span>
        <span className="block font-semibold leading-5">{to.number === START ? t("constitution.preamble") : t("constitution.article", { number: to.number })}</span>
        {to.title && <span className="mt-0.5 block text-sm leading-5 max-sm:hidden">{to.title}</span>}</span>
    </Link>
  );
}

const rows = "m-0 mt-6 max-w-[70ch] list-none p-0";
const row = "border-t border-line-soft py-5";

function Listed({ view, id }: { view: ConstitutionView; id: ListId }) {
  return (
    <section aria-labelledby="list">
      <h2 id="list" className={h2}>{t(`constitution.list.${id}` as MessageKey)}</h2>
      <p className="m-0 mt-2 max-w-[60ch] text-lg">{t(`constitution.lead.${id}` as MessageKey, { n: view.amendments.length, all: AMENDMENTS_MADE })}</p>
      {listParts(view, id).map((p) => (
        <ul key={p.number} aria-label={p.name} className="m-0 mt-6 grid list-none gap-x-8 p-0 md:grid-cols-2">
          {p.articles.map((a) => (
            <li key={a.number} className="border-t border-line-soft"><Link prefetch={false} href={articleHref(a.number)} className={`grid min-h-11 grid-cols-[3.25rem_minmax(0,1fr)] items-baseline py-3 leading-5 text-ink underline-offset-4 hover:underline ${focusRing}`}>
              <span className="font-semibold tabular-nums">{a.number}</span><span>{a.title}{a.repealed && <span className="text-ink-muted"> {t("constitution.repealedMark")}</span>}</span>
            </Link></li>
          ))}
        </ul>
      ))}
      {id === "amendments" && <ul className={rows}>{view.amendments.map((a) => <li key={a.number} className={row}><h3 className="m-0 text-lg font-semibold">{amendmentName(a)}</h3><p className="m-0 mt-1">{a.description}</p><ArticleLinks articles={a.articles} /></li>)}</ul>}
      {id === "cases" && <ul className={rows}>{view.cases.map((c) => <li key={c.id} className={row}><CaseText c={c} /><ArticleLinks articles={c.articles} /></li>)}</ul>}
      {id === "doctrines" && <ul className={rows}>{DOCTRINES_DATA.map((d) => <li key={d.id} className={row}><h3 className="m-0 text-lg font-semibold">{d.name}</h3><p className="m-0 mt-1">{d.description}</p>{d.landmarkCase && <p className="m-0 mt-1 text-sm text-ink-muted">{d.landmarkCase}, {d.caseYear}</p>}<ArticleLinks articles={d.relatedArticles} /></li>)}</ul>}
      {!LIST_PARTS[id] && <p className="m-0 mt-4 text-sm text-ink-muted">{t("constitution.plainNote")}</p>}
    </section>
  );
}

/** The middle of the page: the Preamble, one Article, or a list. `article` is null when the backend did not answer. */
export function Reader({ view, at, article }: { view: ConstitutionView; at: ReaderAt; article: ConstitutionArticleView | null }) {
  const part = view.parts.find((p) => p.articles.some((a) => a.number === at.article));
  const listed = part?.articles.find((a) => a.number === at.article);
  const [previous, next] = neighbours(view.parts, at.article);
  const note = listed && TEXT_NOTES[listed.number];
  return (
    <>
      <Filters view={view} show={at.show} />
      <div className="mt-6 md:mt-8">
        {at.notice && <p role="alert" className="surface-solid m-0 mb-6 rounded-card px-4 py-3">{t("constitution.unknown")}</p>}
        {at.show ? <Listed view={view} id={at.show} /> : (
          <div className="gap-12 xl:grid xl:grid-cols-[minmax(0,1fr)_300px]">
            <article className="min-w-0">
              {listed && part ? (
                <>
                  <p className="m-0 mb-2 text-ink-muted">{t("constitution.part", { part: part.number })} · {part.name}</p>
                  <h2 className={h2}><span className="text-accent">{t("constitution.article", { number: listed.number })}</span> {listed.title}</h2>
                  {listed.repealed && <p className="m-0 mt-4"><Chip>{t("constitution.repealed")}</Chip></p>}
                  {note && <p className="surface-solid m-0 mt-5 max-w-[65ch] rounded-card px-4 py-3"><strong>{t(`constitution.note.${note.kind}` as MessageKey)}</strong> {note.text}
                    {note.kind === "changed" && <> <a href={AMENDMENT_107_URL} className={`text-accent underline underline-offset-4 ${focusRing}`}>{t("constitution.note.act")}</a></>}</p>}
                  {article ? <Text text={article.text} /> : <p role="alert" className="m-0 mt-6 text-lg">{t("constitution.textFailed")}</p>}
                </>
              ) : <><h2 className={h2}>{t("constitution.preamble")}</h2><Text text={PREAMBLE} /></>}
              <Official />
              <nav aria-label={t("constitution.turn")} className="mt-4 grid max-w-[65ch] grid-cols-2 gap-3"><Turn to={previous} /><Turn to={next} next /></nav>
            </article>
            {article && <ArticleSide article={article} />}
          </div>
        )}
      </div>
    </>
  );
}
