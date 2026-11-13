import type { NextConfig } from "next";

// Conservative security headers for the public deploy. These are safe for a
// content-browsing site; revisit the CSP if you later embed third-party
// widgets beyond the YouTube iframes already used by ArtifactViewer.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  // Don't advertise the framework/version.
  poweredByHeader: false,

  // The link-preview cards (app/og/**, lib/og.tsx) read their fonts from disk
  // at request time; a path built from process.cwd() is not traced on its own.
  outputFileTracingIncludes: {
    "/og/**": ["./src/assets/og-fonts/*.ttf"],
  },

  experimental: {
    // Turbopack's on-disk dev cache (default ON since Next 16.1, persisted to
    // .next/dev/cache/turbopack) is the cause of the recurring "arena 404s"
    // — and of every other admin page that intermittently vanished. The cache
    // restores a stale view of the app-router file tree across dev sessions,
    // and a route it has lost is served as a 404 rather than being recompiled.
    // Symptom to recognise: a page 404s even though its file exists and never
    // calls notFound() (challenges/[cSlug]/edit is a client component that
    // cannot 404 at all), and one `touch` of the page file brings it straight
    // back without a restart. Wiping .next "fixed" it only until the next
    // session persisted another bad snapshot.
    //
    // Cost of turning it off: slower cold `pnpm dev` start and first compile.
    // Worth it — a route silently disappearing is not a survivable dev loop.
    turbopackFileSystemCacheForDev: false,

    // ─── Client Cache: make "go back" reuse what it already fetched ─────────
    //
    // Every page in this app exports `force-dynamic`, and for a dynamic page
    // Next's Client Cache TTL defaults to ZERO (it was 30s until v15.0.0). So
    // navigating benchmark -> challenge -> back re-rendered the benchmark page
    // on the server every single time, from scratch. Measured 2026-09-10: the
    // coding overview is a ~0.2s server round trip and the 24-model cybertruck
    // arena is a 1.8MB RSC payload, and NONE of it was being reused.
    //
    // 30s is chosen to be shorter than the gap between recording a round and
    // going to look at it, so a freshly written run is not hidden behind a
    // stale list. If you ever do see a stale page, it is one router.refresh()
    // (or F5) away -- lower this number rather than living with it.
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },

  // Note: this Next version does not run ESLint during `next build` (verified
  // against node_modules/next/dist/build), so the pre-existing
  // react-hooks/set-state-in-effect lint errors in Nav.tsx / ModelPickerModal.tsx
  // do NOT block the production build. They're still worth fixing — run
  // `pnpm lint`.

  // Once the site has its own domain (PUBLIC_SITE_URL, set in the Vercel project
  // after the domain shows as valid there), the vercel.app address 301s to it so
  // links and search results gather on one URL. Unset, nothing redirects: a
  // deploy that goes out before DNS works cannot send visitors to a dead domain.
  // Preview deployments have their own hosts and are not affected.
  async redirects() {
    const target = process.env.PUBLIC_SITE_URL;
    if (!target) return [];
    const origin = new URL(target).origin;
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "johanna-benchmarks.vercel.app" }],
        destination: `${origin}/:path*`,
        permanent: true,
      },
    ];
  },

  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
