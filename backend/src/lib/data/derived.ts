// Facts computed from stored ones (Story 9.8 D-4); shown with how they were computed, never as sourced.

/** The ages at which an Office's holder retires: Supreme Court judges at 65 (Article 124(2)). */
export const RETIREMENT_AGE: Readonly<Record<string, number>> = { "union.chief-justice": 65, "union.supreme-court-judge": 65 };

/** The retirement age of an Office: the table above, or 62 for every High Court Office `hc.<court>.*` (Article 217(1), Story 9.9). */
export const retirementAgeOf = (catalogueKey: string): number | undefined =>
  RETIREMENT_AGE[catalogueKey] ?? (/^hc\.[a-z-]+\.(chief-justice|judges)$/.test(catalogueKey) ? 62 : undefined);

/**
 * The last day in office of someone who holds it "until he attains the age of N years", from a YYYY-MM-DD date of birth:
 * the day before the Nth birthday (one attains an age on the day before the anniversary; CJI Chandrachud, born 1959-11-11,
 * retired 2024-11-10). A 29 February birthday has its anniversary on 1 March in a common year.
 */
export function retirementDate(dob: string, age: number): string {
  const [y, m, d] = dob.split("-").map(Number);
  const anniversary = new Date(Date.UTC(y + age, m - 1, d)); // 29 Feb rolls to 1 Mar in a common year
  return new Date(anniversary.getTime() - 86_400_000).toISOString().slice(0, 10);
}
