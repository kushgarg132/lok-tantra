import { AskHome } from "@/components/answer/AskHome";
import { articleOfDay, excerpt } from "@/components/home/home-model";
import type { HomeHolder } from "@/components/home/InOfficeToday";
import { holderText } from "@/components/power/OfficeCardButton";
import { OFFICE_CARDS } from "@/data/office-cards";
import { apiGetSoon, FACT_REVALIDATE } from "@/lib/api/server";
import { t } from "@/lib/i18n";
import { holderAt } from "@/lib/power/power-model";
import type { ConstitutionView } from "@/types/views/constitution";
import type { PowerView } from "@/types/views/power";
import { todayInIndia } from "@shared/dates";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const today = todayInIndia();
  // The Ask box needs none of this data, so a slow backend costs its card, not the page.
  const [power, constitution] = await Promise.all([
    apiGetSoon<PowerView>("/api/views/power", { revalidate: FACT_REVALIDATE }), apiGetSoon<ConstitutionView>("/api/views/constitution", { revalidate: FACT_REVALIDATE }),
  ]);
  // Always the same three offices.
  const holders = power && (["president", "pm", "supreme-court"] as const).map((id): HomeHolder => {
    const card = OFFICE_CARDS.find((c) => c.id === id)!;
    return { id, name: id === "supreme-court" ? t("home.office.cji") : card.name, holder: holderText({ ...card, holderRole: null }, holderAt(id, power.offices.find((o) => o.id === id), today, today)) };
  });
  const article = constitution?.articles.find((a) => a.number === articleOfDay(today));
  return <AskHome holders={holders} article={article ? { number: article.number, title: article.title, text: excerpt(article.text) } : null} />;
}
