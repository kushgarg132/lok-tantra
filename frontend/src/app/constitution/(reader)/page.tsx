import type { Metadata } from "next";
import { Official, Reader, Text } from "@/components/constitution/Reader";
import { apiGetSoon, FACT_REVALIDATE } from "@/lib/api/server";
import { PREAMBLE } from "@/data/constitution/source";
import { readerAt, START } from "@/lib/constitution/reader-model";
import { t, type MessageKey } from "@/lib/i18n";
import type { ConstitutionArticleView, ConstitutionView } from "@/types/views/constitution";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ article?: string | string[]; show?: string | string[] }> };
const getView = () => apiGetSoon<ConstitutionView>("/api/views/constitution/parts", { revalidate: FACT_REVALIDATE });

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const [params, view] = await Promise.all([searchParams, getView()]);
  const at = view && readerAt(view.parts, params);
  const title = view?.parts.flatMap((p) => p.articles).find((a) => a.number === at?.article)?.title;
  const name = at?.show ? t(`constitution.list.${at.show}` as MessageKey) : title && `${t("constitution.article", { number: at!.article })}: ${title}`;
  return { title: name || t("constitution.metaTitle"), description: t("constitution.metaDescription") };
}

export default async function ConstitutionPage({ searchParams }: Props) {
  const [params, view] = await Promise.all([searchParams, getView()]);
  if (!view?.parts.length) return (
    <>
      <p role="alert" className="surface-solid m-0 mb-8 rounded-card px-4 py-3">{t("constitution.failed")}</p>
      <h2 className="m-0 font-display text-2xl font-medium">{t("constitution.preamble")}</h2><Text text={PREAMBLE} /><Official />
    </>
  );
  const at = readerAt(view.parts, params);
  const article = at.show || at.article === START ? null
    : await apiGetSoon<ConstitutionArticleView>(`/api/views/constitution/article/${at.article}`, { revalidate: FACT_REVALIDATE });
  return <Reader view={view} at={at} article={article} />;
}
