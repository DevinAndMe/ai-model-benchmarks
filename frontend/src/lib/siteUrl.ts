// The public site's address, for the sitemap, robots.txt and absolute metadata
// URLs. Set PUBLIC_SITE_URL in the Vercel project once the custom domain
// (planned: https://benchmarks.johannahendrix.com) shows as valid there; that
// also turns on the vercel.app -> custom domain redirect in next.config.ts.
// Until then the vercel.app address is the canonical one.
//
// Deliberately not NEXT_PUBLIC_SITE_URL: that one is the OpenRouter referer
// header in admin mode (lib/openrouter.ts) and is localhost in .env.
export const SITE_URL = (process.env.PUBLIC_SITE_URL ?? "https://johanna-benchmarks.vercel.app").replace(
  /\/+$/,
  ""
);
