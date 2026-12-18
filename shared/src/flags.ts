// Story 8.14 (M18): the coverage pages stay ADMIN-only until Story 13.10 turns this on. Set the same value in
// backend/.env and the Vercel project. Server-side only: a browser bundle always reads it as off.
export const coveragePublic = (): boolean => process.env.COVERAGE_PUBLIC === "true";

/** Pages behind the flag, by first path segment. */
export const COVERAGE_PAGES = ["p", "o", "place", "me", "groups"];
export const isCoveragePage = (pathname: string): boolean => COVERAGE_PAGES.includes(pathname.split("/")[1]);
