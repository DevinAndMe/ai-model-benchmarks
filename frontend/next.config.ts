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
  },

  // Note: this Next version does not run ESLint during `next build` (verified
  // against node_modules/next/dist/build), so the pre-existing
  // react-hooks/set-state-in-effect lint errors in Nav.tsx / ModelPickerModal.tsx
  // do NOT block the production build. They're still worth fixing — run
  // `pnpm lint`.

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
