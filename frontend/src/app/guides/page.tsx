import type { Metadata } from "next";
import { GuideList } from "@/components/guides/GuideList";
import { GUIDES } from "@/data/guides";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("guides.metaTitle"), description: t("guides.metaDescription") };

export default function GuidesPage() {
  return <GuideList guides={GUIDES} />;
}
