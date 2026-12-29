import Link from "next/link";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";

export interface HomeArticle { number: string; title: string; text: string }

export function ArticleToday({ article }: { article: HomeArticle }) {
  return (
    <section aria-labelledby="home-article" className="surface-clear rounded-card p-5">
      <h2 id="home-article" className="m-0 font-display text-2xl font-medium tracking-[-0.01em]">{t("home.article.title", { number: article.number })}</h2>
      <p className="m-0 mt-2 font-semibold">{article.title}</p>
      <p className="m-0 mt-2 text-ink-muted">{article.text}</p>
      <Link href={`/constitution?article=${article.number}`} className={`mt-2 inline-flex min-h-11 items-center font-semibold text-accent underline underline-offset-4 ${focusRing}`}>{t("home.article.read", { number: article.number })}</Link>
    </section>
  );
}
