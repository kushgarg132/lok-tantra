import { copy } from "@shared/copy";
import { t } from "@/lib/i18n";

const FMT = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "2024-06-04" or an ISO time -> "4 Jun 2024" (UTC, as the backend writes dates). */
export const formatDate = (iso: string): string => FMT.format(new Date(iso));

/** 1 -> "1st", 12 -> "12th", 22 -> "22nd". */
export function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return `${n}${suffix}`;
}

/** An address safe for href: http(s) only, so a stored `javascript:` value is never a live link. */
export const safeHref = (url: string): string | undefined => (/^https?:\/\//i.test(url) ? url : undefined);

/** A stored value we have no words for ("withdrawn") is shown as it is. */
export const asText = (v: string) => v.replaceAll("_", " ");
/** The result of a candidacy; only `won` and `lost` are read as such. */
export const resultText = (r: string) => (r === "won" ? t("profile.result.won") : r === "lost" ? t("profile.result.lost") : asText(r));

/** The fixed line of every declared case (CV-FR-10). */
export const caseDisclaimer = (year: number) => copy.affidavitCase.replace("{year}", String(year));
