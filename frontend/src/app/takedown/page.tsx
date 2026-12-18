import type { Metadata } from "next";
import { GrievanceContact, LegalPage } from "@/components/legal/LegalPage";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("legal.takedown.title"), description: t("legal.takedown.description") };

/** CV-FR-20 / V3: a notice becomes a Suppression with noticeRef (/admin/suppressions); cached pages clear within 10 minutes (FACT_REVALIDATE + FACT_CACHE in next.config.mjs). */
export default function TakedownPage() {
  return (
    <LegalPage
      title="legal.takedown.title"
      lead="legal.takedown.lead"
      sections={[
        { h: "legal.takedown.send.h", list: ["legal.takedown.send.li1", "legal.takedown.send.li2", "legal.takedown.send.li3", "legal.takedown.send.li4", "legal.takedown.send.li5"] },
        { h: "legal.takedown.next.h", ps: ["legal.takedown.next.p1", "legal.takedown.next.p2", "legal.takedown.next.p3"] },
        { h: "legal.takedown.contact.h", children: <GrievanceContact pending="noChannel" /> },
      ]}
    />
  );
}
