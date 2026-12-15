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
// Power Explorer replaced the old Power Structure page (Story 1.4). permanent = 308.
nextConfig.redirects = async () => [
  { source: "/power-structure", destination: "/power-explorer", permanent: true },
  { source: "/assistant", destination: "/", permanent: true },
  { source: "/search", destination: "/", permanent: true },
];

// ── CDN + Cache-Control headers ───────────────────────────────────────────────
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
  // Constitution / parties / election pages — ISR-friendly
  // CDN caches for 5 min; browser for 60 s; falls back to stale for 1 day
  {
    source: "/(constitution|parties|elections|judiciary|power-explorer)",
    headers: [
      { key: "Cache-Control", value: "public, max-age=60, s-maxage=300, stale-while-revalidate=86400" },
    ],
  },
  // API routes that are safe to cache at edge (read-only, source-verified data)
  {
    source: "/api/(parties|timeline|institutions|judiciary|graph/:path*)",
    headers: [
      { key: "Cache-Control", value: "public, max-age=60, s-maxage=300, stale-while-revalidate=3600" },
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
