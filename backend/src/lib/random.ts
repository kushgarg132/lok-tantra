import { randomInt } from "crypto";

/** `n` items of `items` in random order, or all when there are fewer; each is equally likely. */
export function randomSample<T>(items: T[], n: number): T[] {
  const a = [...items], size = Math.min(n, a.length);
  for (let i = 0; i < size; i++) { const j = randomInt(i, a.length); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, size);
}
