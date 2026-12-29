/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  // Sharp is a native module used server-side only for image processing
  serverExternalPackages: ["sharp"],
  experimental: {
    // Compile TS from ../shared through the tsconfig aliases (@/types, @/data).
    externalDir: true,
    // The /api rewrite proxies to the backend with a 30 s default timeout; search reindex,
    // batch media ingest and the assistant can take longer, as they could in-process before.
    proxyTimeout: 120_000,
  },
  images: {
    remotePatterns: [
      // Official government sources
      { protocol: "https", hostname: "**.eci.gov.in" },
      { protocol: "https", hostname: "**.gov.in" },
      { protocol: "https", hostname: "**.nic.in" },
      { protocol: "https", hostname: "sansad.in" },
      { protocol: "https", hostname: "loksabha.nic.in" },
      { protocol: "https", hostname: "rajyasabha.nic.in" },
      { protocol: "https", hostname: "pib.gov.in" },
      { protocol: "https", hostname: "india.gov.in" },
      // Trusted fallback sources
      { protocol: "https", hostname: "upload.wikimedia.org" },
      { protocol: "https", hostname: "commons.wikimedia.org" },
      // Cloudflare R2 / custom CDN
      { protocol: "https", hostname: "**.r2.cloudflarestorage.com" },
      { protocol: "https", hostname: "media.loktantra.in" },
      // AWS S3
      { protocol: "https", hostname: "**.s3.amazonaws.com" },
      { protocol: "https", hostname: "**.s3.*.amazonaws.com" },
    ],
    formats: ["image/webp", "image/avif"],
    minimumCacheTTL: 86400, // 24 hours
  },
};

// ── API routes served by the Fastify backend ─────────────────────────────────
// Every /api/* request goes to the backend (Next serves no API routes). In development Next
// rewrites it to BACKEND_URL; in production Vercel does (frontend/vercel.json, to the VM).
// Self-hosted `next start`: set BACKEND_URL (or API_BASE_URL) at build time to rewrite in
// production too. Not on Vercel, where vercel.json already proxies.
const BACKEND_URL = (process.env.BACKEND_URL ?? process.env.API_BASE_URL)?.replace(/\/+$/, "");
const DEV = process.env.NODE_ENV !== "production";
// Without a backend URL, server pages on Vercel would call localhost and render empty.
if (process.env.VERCEL && !BACKEND_URL) {
  throw new Error("Set API_BASE_URL (the backend URL) in the Vercel project env");
}
nextConfig.rewrites = async () =>
  DEV || (BACKEND_URL && !process.env.VERCEL)
    ? [{ source: "/api/:path*", destination: `${BACKEND_URL ?? "http://localhost:4000"}/api/:path*` }]
    : [];

// ── Redirects ─────────────────────────────────────────────────────────────────
// /power replaced these pages (redesign phase 3); Next keeps the query, so an old focus and date still open. permanent = 308.
nextConfig.redirects = async () => [
  ...["/power-explorer", "/power-structure", "/graph", "/atlas", "/timeline", "/democracy-live"].map((source) => ({ source, destination: "/power", permanent: true })),
  { source: "/funding", destination: "/elections#money", permanent: true },
  { source: "/parties", destination: "/elections", permanent: true },
  { source: "/judiciary", destination: "/power/courts", permanent: true },
  { source: "/bureaucracy", destination: "/power/administration", permanent: true },
  { source: "/acts", destination: "/constitution/acts", permanent: true },
  ...["/citizen-action", "/learn", "/simulator"].map((source) => ({ source, destination: "/guides", permanent: true })),
  { source: "/assistant", destination: "/", permanent: true },
  { source: "/search", destination: "/", permanent: true },
  ...(process.env.COVERAGE_PUBLIC === "true" ? [{ source: "/representatives", destination: "/me", permanent: false }] : []),
];

// ── CDN + Cache-Control headers ───────────────────────────────────────────────
// Fact pages: the CDN keeps a page at most 2 min (s-maxage + stale-while-revalidate). With the data cache's
// FACT_REVALIDATE (360 s) served once stale, the worst case is 360 + 2 × 120 = 600 s (cache-headers.test.ts), so a
// hidden Fact clears within 10 minutes. No browser max-age, so a browser does not add its own minute.
const FACT_CACHE = "public, s-maxage=60, stale-while-revalidate=60";
nextConfig.headers = async () => [
  // Immutable long cache for all hashed Next.js static chunks
  {
    source: "/_next/static/:path*",
    headers: [
      { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
    ],
  },
  // Static public assets — 24-hour browser cache, CDN revalidates weekly
  {
    source: "/icons/:path*",
    headers: [
      { key: "Cache-Control", value: "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400" },
    ],
  },
  // Constitution / parties / election pages: a hidden Fact must leave every cached page within 10 minutes
  // (CV-FR-20, V3, Story 13.7; the Takedown page says so).
  {
    source: "/(constitution|parties|elections|power|coverage)?",
    headers: [
      { key: "Cache-Control", value: FACT_CACHE },
    ],
  },
  // The same pages and the other public hubs are dynamic, so Next answers `private, no-store` over the rule above.
  // Vercel reads this header first and does not send it on. Never add a page that differs by visitor.
  {
    source: "/(constitution|parties|elections|power|power/courts|power/administration|coverage|representatives|constitution/acts)?",
    headers: [
      { key: "Vercel-CDN-Cache-Control", value: FACT_CACHE },
    ],
  },
  // The hierarchy's Union chart (no ?chart=). The Courts and State charts show an admin more until COVERAGE_PUBLIC is on.
  {
    source: "/power/hierarchy",
    ...(process.env.COVERAGE_PUBLIC !== "true" && { missing: [{ type: "query", key: "chart" }] }),
    headers: [{ key: "Vercel-CDN-Cache-Control", value: FACT_CACHE }],
  },
  // People and place pages (Story 13.7 AC 3). Cached by the CDN only once they are public: while COVERAGE_PUBLIC
  // is off they are ADMIN-only per request, and a shared cache would hand an admin's page to anyone.
  // Every COVERAGE_PAGES entry (shared/src/flags.ts; cache-headers.test.ts keeps the two lists equal).
  ...["/(p|o|place|me|groups)", "/(p|o|place|me|groups)/:path*"].map((source) => ({
    source,
    headers: [{ key: "Cache-Control", value: process.env.COVERAGE_PUBLIC === "true" ? FACT_CACHE : "private, no-store" }],
  })),
  // An error report's status page (Story 13.5): the private token is in the path, so no shared cache and no Referer.
  {
    source: "/report/:path*",
    headers: [{ key: "Cache-Control", value: "private, no-store" }, { key: "Referrer-Policy", value: "no-referrer" }],
  },
  // Read-only Fact APIs: the same 10-minute bound as the pages (the backend drops a hidden Fact at once).
  {
    source: "/api/(parties|timeline|institutions|judiciary|coverage)/:path*",
    headers: [
      { key: "Cache-Control", value: FACT_CACHE },
    ],
  },
  // No cache for auth, user-specific, AI, and admin routes
  {
    source: "/api/(auth|assistant|moderation|admin|representatives/discover)/:path*",
    headers: [
      { key: "Cache-Control", value: "private, no-store" },
    ],
  },
  // Health check — never cache
  {
    source: "/api/health",
    headers: [
      { key: "Cache-Control", value: "no-store" },
    ],
  },
];

export default nextConfig;
