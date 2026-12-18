import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal/LegalPage";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("legal.terms.title"), description: t("legal.terms.description") };

export default function TermsPage() {
  return (
    <LegalPage
      title="legal.terms.title"
      lead="legal.terms.lead"
      sections={[
        { h: "legal.terms.about.h", ps: ["legal.terms.about.p1", "legal.terms.about.p2"] },
        { h: "legal.terms.sources.h", ps: ["legal.terms.sources.p1", "legal.terms.sources.p2"] },
        { h: "legal.terms.use.h", ps: ["legal.terms.use.p1", "legal.terms.use.p2"] },
        { h: "legal.terms.accounts.h", ps: ["legal.terms.accounts.p1"] },
        {
          h: "legal.terms.corrections.h",
          children: <p className="m-0 mt-2"><Link href="/takedown" className={`underline ${focusRing}`}>{t("legal.terms.corrections.p1")}</Link></p>,
        },
        { h: "legal.terms.changes.h", ps: ["legal.terms.changes.p1"] },
      ]}
    />
  );
}
