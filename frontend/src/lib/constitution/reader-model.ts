import type { ArticleRef, ConstitutionPartView } from "@/types/views/constitution";

/** The page opens here. */
export const START = "preamble";
export const LISTS = ["rights", "duties", "amendments", "cases", "doctrines"] as const;
export type ListId = (typeof LISTS)[number];
export interface ReaderAt { article: string; show: ListId | null; notice: "unknown" | null }

export const articleHref = (number: string) => (number === START ? "/constitution" : `/constitution?article=${encodeURIComponent(number)}`);

/** "Art. 21-A(1)" is "21A"; null when it names no Article. */
function articleNumber(s: string): string | null {
  const m = /^(?:art(?:icle)?\.?\s*)?(\d{1,3})[\s-]*([a-z]{0,2})\s*(?:\(.*)?$/i.exec(s.trim());
  return m && m[1] + m[2].toUpperCase();
}

export function readerAt(parts: ConstitutionPartView[], params: { article?: string | string[]; show?: string | string[] }): ReaderAt {
  const asked = [params.article].flat()[0]?.trim() ?? "";
  const show = LISTS.find((x) => x === [params.show].flat()[0]) ?? null;
  if (!asked) return { article: START, show, notice: null };
  const number = articleNumber(asked);
  if (number && parts.some((p) => p.articles.some((a) => a.number === number))) return { article: number, show: null, notice: null };
  return { article: START, show: null, notice: asked.toLowerCase() === START ? null : "unknown" };
}

/** The Articles before and after, in the order of the Constitution; the Preamble comes first. */
export function neighbours(parts: ConstitutionPartView[], number: string): [ArticleRef | null, ArticleRef | null] {
  const all: ArticleRef[] = [{ number: START, title: "" }, ...parts.flatMap((p) => p.articles)];
  const i = all.findIndex((a) => a.number === number);
  const ref = (a?: ArticleRef) => (a ? { number: a.number, title: a.title } : null);
  return i < 0 ? [null, null] : [ref(all[i - 1]), ref(all[i + 1])];
}

/** Articles whose number starts with, or whose title holds every word of, what was typed. */
export function matchArticles(parts: ConstitutionPartView[], typed: string) {
  const all = parts.flatMap((p) => p.articles), number = articleNumber(typed);
  if (number) return all.filter((a) => a.number.startsWith(number));
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? all.filter((a) => words.every((w) => a.title.toLowerCase().includes(w))) : [];
}

/** The stored text, one entry a paragraph: how deep it stands, its mark "(1)" or "(2)(a)", and its words. */
export const paragraphs = (text: string) => text.split("\n").map((line) => {
  const [, tabs, mark, words] = /^(\t*)((?:\(\w+\)\s?)*)(.*)$/.exec(line)!;
  return { depth: tabs.length, mark: mark.trim(), text: words, omitted: words === "Omitted." };
});
