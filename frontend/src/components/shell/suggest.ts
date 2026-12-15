/** Suggested questions containing every typed word (case-insensitive); all of them for empty input. */
export function matchSuggestions(all: readonly string[], input: string, limit = 5): string[] {
  const words = input.toLowerCase().split(/\s+/).filter(Boolean);
  return all.filter((q) => words.every((w) => q.toLowerCase().includes(w))).slice(0, limit);
}
