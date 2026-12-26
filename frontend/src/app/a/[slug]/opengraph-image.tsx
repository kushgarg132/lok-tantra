import { ImageResponse } from "next/og";
import type { AnswerCard } from "@/types/answer-card";
import { apiGetOr, FACT_REVALIDATE } from "@/lib/api/server";
import { t } from "@/lib/i18n";
import { provenanceLine } from "@/components/answer/answer-model";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const dynamic = "force-dynamic";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const card = await apiGetOr<AnswerCard | null>(`/api/answers/${encodeURIComponent(slug)}`, null, { revalidate: FACT_REVALIDATE });
  const eyebrow = { display: "flex", fontSize: 28, letterSpacing: 3, textTransform: "uppercase" as const, color: "#5C5A55" };
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#FBFAF6", color: "#141414", padding: 64, fontFamily: "serif", borderTop: "12px solid #C8331B" }}>
        <div style={eyebrow}>{t("brand.name")}</div>
        <div style={{ display: "flex", flexDirection: "column", width: "100%" }}>
          {card ? (
            <div style={{ display: "flex", flexDirection: "column", width: "100%" }}>
              <div style={{ display: "flex", fontSize: 34, color: "#5C5A55" }}>{card.question}</div>
              <div style={{ display: "flex", fontSize: 56, fontWeight: 700, lineHeight: 1.1, marginTop: 16, width: "100%" }}>{card.shortAnswer}</div>
            </div>
          ) : (
            <div style={{ display: "flex", fontSize: 68, fontWeight: 700, lineHeight: 1.1 }}>{t("home.title")}</div>
          )}
        </div>
        <div style={{ display: "flex", fontSize: 24, color: "#5C5A55" }}>{card ? provenanceLine(card) : t("home.lead")}</div>
      </div>
    ),
    size,
  );
}
