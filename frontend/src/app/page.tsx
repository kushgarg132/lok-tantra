import { AskHome } from "@/components/answer/AskHome";
import { articleOfDay, excerpt } from "@/components/home/home-model";
import type { HomeHolder } from "@/components/home/InOfficeToday";
import { holderText } from "@/components/power/OfficeCardButton";
import { GUIDES } from "@/data/guides";
import { OFFICE_CARDS } from "@/data/office-cards";
import { apiGetSoon, FACT_REVALIDATE } from "@/lib/api/server";
import { t } from "@/lib/i18n";
import { holderAt } from "@/lib/power/power-model";
import type { ConstitutionArticleView } from "@/types/views/constitution";
import type { PowerView } from "@/types/views/power";
import { todayInIndia } from "@shared/dates";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const today = todayInIndia();
  // The Ask box needs none of this data, so a slow backend costs its card, not the page.
  const [power, article] = await Promise.all([
    apiGetSoon<PowerView>("/api/views/power", { revalidate: FACT_REVALIDATE }), apiGetSoon<ConstitutionArticleView>(`/api/views/constitution/article/${articleOfDay(today)}`, { revalidate: FACT_REVALIDATE }),
  ]);
  // Always the same three offices.
  const holders = power && (["president", "pm", "supreme-court"] as const).map((id): HomeHolder => {
    const card = OFFICE_CARDS.find((c) => c.id === id)!;
    return { id, name: id === "supreme-court" ? t("home.office.cji") : card.name, holder: holderText({ ...card, holderRole: null }, holderAt(id, power.offices.find((o) => o.id === id), today, today)) };
  });
  const guides = GUIDES.filter((g) => g.kind === "do").map(({ slug, title }) => ({ slug, title }));
  return <AskHome guides={guides} holders={holders} article={article ? { number: article.number, title: article.title, text: excerpt(article.text) } : null} />;
}
