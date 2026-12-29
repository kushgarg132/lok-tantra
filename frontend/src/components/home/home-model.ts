import { HOME_ARTICLES } from "@/data/home-articles";

/** One Article a day, in turn: days since 1970-01-01 modulo the length of the list. `today` is YYYY-MM-DD. */
export const articleOfDay = (today: string, numbers: string[] = HOME_ARTICLES): string =>
  numbers[Math.floor(Date.parse(today) / 86_400_000) % numbers.length];

/** The first `max` characters at most, cut at a word. */
export function excerpt(text: string, max = 240): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max + 1).replace(/\s+\S*$/, "").replace(/[\s,;:.]+$/, "")}…`;
}

export function pinState(input: string): { digits: string; hint: "six-digits" | "first-digit" | null } {
  const digits = input.replace(/\s+/g, "");
  return { digits, hint: !/^\d{6}$/.test(digits) ? "six-digits" : digits[0] === "0" ? "first-digit" : null };
}

export interface Mp { id: string; name: string; party: string; constituency: string; state: string }
export type PinResult = { kind: "mps"; mps: Mp[] } | { kind: "none" } | { kind: "error" };

/** Lok Sabha members only. More than five results is a whole State: the backend's answer to a PIN it cannot place. */
export function pinResult(status: number, body: unknown): PinResult {
  const data = (body as { data?: unknown } | null)?.data;
  if (status !== 200 || !Array.isArray(data)) return { kind: "error" };
  const mps = (data as (Mp & { chamber: string | null })[]).filter((p) => p.chamber === "lok_sabha")
    .map(({ id, name, party, constituency, state }) => ({ id, name, party, constituency, state }));
  return data.length > 5 || !mps.length ? { kind: "none" } : { kind: "mps", mps };
}
