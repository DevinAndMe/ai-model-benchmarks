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
