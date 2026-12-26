import { foldName, lookupPlaces } from "@/lib/data/name-search";
import type { PlaceHit } from "@/types/people-search";

export type Place = Pick<PlaceHit, "code" | "name" | "kind" | "parent">;

/** Current States and constituencies of exactly this name, alias or State code ("up"); "Hamirpur, Uttar Pradesh" names one of two. */
export async function matchPlaces(phrase: string): Promise<Place[]> {
  const [name, state] = phrase.split(",").map((x) => foldName(x));
  if (!name || name.length < 2) return [];
  const same = (p: Place & { matched?: string | null }, n: string) => [p.name, p.matched ?? ""].some((x) => foldName(x) === n);
  const hits = (await lookupPlaces(name, 50, 0)).results.filter((p) => same(p, name) && (p.kind === "STATE" || p.kind === "PC"));
  if (!hits.length && /^[a-z]{2}$/.test(name)) return (await lookupPlaces(`IN-${name}`, 5, 0)).results.filter((p) => p.code === `IN-${name.toUpperCase()}`);
  return state ? hits.filter((p) => p.parent && foldName(p.parent.name) === state) : hits;
}
