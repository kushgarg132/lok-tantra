import type { Metadata } from "next";
import { apiGetOr } from "@/lib/api/server";
import type { ConstitutionView } from "@/types/views/constitution";
import { ConstitutionExplorer } from "@/components/constitution/ConstitutionExplorer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Constitution of India — LokTantra",
  description:
    "Interactive constitutional intelligence: explore every article, amendment, fundamental right, DPSP, constitutional doctrine, and landmark judgment.",
};

const ARTICLE_PARAM = /^\d{1,3}[A-Z]{0,2}$/;

export default async function ConstitutionPage({ searchParams }: { searchParams: Promise<{ article?: string | string[] }> }) {
  // ?article=75 (citation panel link): only shapes client UI state; the fetched view is the same.
  const sp = await searchParams;
  const article = typeof sp.article === "string" && ARTICLE_PARAM.test(sp.article) ? sp.article : undefined;
  const { articles, amendments, cases } = await apiGetOr<ConstitutionView>(
    "/api/views/constitution",
    { articles: [], amendments: [], cases: [] },
    { revalidate: 86400 }, // Constitution text changes at most once per day
  );

  return (
    <div className="min-h-screen">
      <section className="bg-linear-to-b from-amber-50 to-white dark:from-slate-900 dark:to-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-10">
          <div className="flex items-center gap-2 mb-4">
            <span className="badge-saffron">AI-Powered</span>
            <span className="badge-navy">{articles.length}+ Articles</span>
            <span className="badge-chakra">{amendments.length} Amendments</span>
          </div>
          <h1 className="text-3xl md:text-4xl font-display font-extrabold tracking-tight">
            Constitutional Intelligence
          </h1>
          <p className="mt-3 text-lg text-slate-600 dark:text-slate-400 max-w-3xl">
            Ask any question about the Indian Constitution in plain English. Explore every article,
            amendment, fundamental right, directive principle, landmark judgment, and constitutional doctrine.
          </p>
        </div>
      </section>

      <ConstitutionExplorer
        key={article ?? ""} // a new ?article= (soft navigation) re-opens the explorer on it
        initialArticle={article}
        articles={articles}
        amendments={amendments}
        cases={cases}
      />
    </div>
  );
}
