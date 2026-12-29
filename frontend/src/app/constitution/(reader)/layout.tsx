import type { ReactNode } from "react";
import { Head } from "@/components/constitution/Head";
import { PartsNav } from "@/components/constitution/PartsNav";
import { apiGetSoon, FACT_REVALIDATE } from "@/lib/api/server";
import type { ConstitutionView } from "@/types/views/constitution";

/** The list of Parts stays in place while the Article beside it changes. */
export default async function ReaderLayout({ children }: { children: ReactNode }) {
  const view = await apiGetSoon<ConstitutionView>("/api/views/constitution/parts", { revalidate: FACT_REVALIDATE });
  return (
    <Head current="text">
      <div className="mt-6 grid gap-x-12 gap-y-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        {view?.parts.length ? <PartsNav parts={view.parts} /> : <span className="max-lg:hidden" />}
        <div className="min-w-0">{children}</div>
      </div>
    </Head>
  );
}
