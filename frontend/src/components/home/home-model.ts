import { HOME_ARTICLES } from "@/data/home-articles";

/** One Article a day, in turn: days since 1970-01-01 modulo the length of the list. `today` is YYYY-MM-DD. */
export const articleOfDay = (today: string, numbers: string[] = HOME_ARTICLES): string =>
  numbers[Math.floor(Date.parse(today) / 86_400_000) % numbers.length];

/** The first `max` characters at most, cut at a word. */
export function excerpt(text: string, max = 240): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max + 1).replace(/\s+\S*$/, "").replace(/[\s,;:.]+$/, "")}…`;
}
