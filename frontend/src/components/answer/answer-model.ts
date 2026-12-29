import type { AnswerBlock, AnswerCard } from "@/types/answer-card";
import { officeByTitle } from "@/data/office-cards";
import { t } from "@/lib/i18n";

export function provenanceLine(card: AnswerCard): string {
  return t("card.provenance", { date: card.provenance.asOf, sources: card.provenance.sources.join(", ") });
}

/** Splits a quote around the first case-insensitive match; the whole quote stays unmarked when absent. */
export function highlightParts(quote: string, highlight: string): { text: string; marked: boolean }[] {
  const i = highlight ? quote.toLowerCase().indexOf(highlight.toLowerCase()) : -1;
  if (i < 0) return [{ text: quote, marked: false }];
  return [
    { text: quote.slice(0, i), marked: false },
    { text: quote.slice(i, i + highlight.length), marked: true },
    { text: quote.slice(i + highlight.length), marked: false },
  ].filter((p) => p.text);
}

export function compareWidths(items: { label: string; value: number }[]): { label: string; value: number; pct: number }[] {
  const max = Math.max(0, ...items.map((i) => i.value));
  return items.map((i) => ({ ...i, pct: max > 0 ? (i.value / max) * 100 : 0 }));
}

/** "Art. 75" / "Article 75A" -> "75" / "75A", the form /constitution accepts. */
export function articleNumber(ref: string): string {
  return ref.replace(/^\s*(art(icle)?\.?)?\s*/i, "").replace(/\s+/g, "");
}

export function exploreHref(card: AnswerCard): string {
  const b: AnswerBlock = card.block;
  const on = card.provenance.asOf;
  if (b.type === "relation") {
    const focus = b.nodes.find((n) => n.kind === "office" || n.kind === "institution");
    if (focus) return `/power?focus=${encodeURIComponent(focus.id)}&on=${on}`;
  }
  if (b.type === "holder") {
    const office = officeByTitle(b.office.title);
    return office ? `/power?office=${office}&on=${on}` : `/o/${b.office.id}`;
  }
  if (b.type === "record" || b.type === "table") return b.href;
  if (b.type === "article") return `/constitution?article=${encodeURIComponent(articleNumber(b.ref))}`;
  return `/power?on=${on}`;
}

export function shareTarget(card: AnswerCard, origin: string): { url: string; title: string; text: string } {
  return { url: `${origin}/a/${card.slug}`, title: card.question, text: card.shortAnswer };
}
