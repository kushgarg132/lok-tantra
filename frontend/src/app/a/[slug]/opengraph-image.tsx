import { ImageResponse } from "next/og";
import type { AnswerCard } from "@/types/answer-card";
import { apiGetOr, FACT_REVALIDATE } from "@/lib/api/server";
import { t } from "@/lib/i18n";
import { LOGO_NAME, LOGO_SEATS, LOGO_YOUR_SEAT } from "@/components/shell/Logo";
import { provenanceLine } from "@/components/answer/answer-model";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const dynamic = "force-dynamic";

// The picture cannot read CSS variables: the light theme's colours as hex (theme/loktantra.ts, --logo-* in globals.css).
const PAPER = "#FAF9F5", INK = "#0E1F2C", MUTED = "#33475A", BLUE = "#006091", LIT = "#00A5C8";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const card = await apiGetOr<AnswerCard | null>(`/api/answers/${encodeURIComponent(slug)}`, null, { revalidate: FACT_REVALIDATE });
  const headline = card?.shortAnswer ?? t("home.title");
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: PAPER, color: INK, padding: 64, borderTop: `12px solid ${BLUE}` }}>
        <svg width="393" height="52" viewBox="0 0 1888 250">
          <g transform="scale(.5)">
            <path fill={BLUE} d={LOGO_SEATS} />
            <path fill={LIT} d={LOGO_YOUR_SEAT} />
            <circle fill={LIT} cx="384" cy="384" r="116" />
          </g>
          <path transform="translate(-33)" fill={INK} d={LOGO_NAME} />
        </svg>
        <div style={{ display: "flex", flexDirection: "column", width: "100%" }}>
          {card && <div style={{ display: "block", lineClamp: 2, fontSize: 34, lineHeight: 1.3, color: MUTED, marginBottom: 16 }}>{card.question}</div>}
          <div style={{ display: "block", lineClamp: 4, fontSize: headline.length > 70 ? 44 : 60, lineHeight: 1.2, letterSpacing: "-0.02em" }}>{headline}</div>
        </div>
        <div style={{ display: "block", lineClamp: 3, fontSize: 24, lineHeight: 1.4, color: MUTED }}>{card ? provenanceLine(card) : t("home.lead")}</div>
      </div>
    ),
    size,
  );
}
