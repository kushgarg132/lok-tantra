import type { Metadata } from "next";
import { GrievanceContact, LegalPage } from "@/components/legal/LegalPage";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("legal.privacy.title"), description: t("legal.privacy.description") };

export default function PrivacyPage() {
  return (
    <LegalPage
      title="legal.privacy.title"
      lead="legal.privacy.lead"
      sections={[
        { h: "legal.privacy.persons.h", ps: ["legal.privacy.persons.p1", "legal.privacy.persons.p2"] },
        { h: "legal.privacy.visitors.h", ps: ["legal.privacy.visitors.p1", "legal.privacy.visitors.p2", "legal.privacy.visitors.p3", "legal.privacy.visitors.p4", "legal.privacy.visitors.p5"] },
        { h: "legal.privacy.rights.h", ps: ["legal.privacy.rights.p1"] },
        { h: "legal.privacy.removal.h", ps: ["legal.privacy.removal.p1", "legal.privacy.removal.p2"] },
        { h: "legal.grievance.heading", children: <GrievanceContact pending="takedown" /> },
      ]}
    />
  );
}
