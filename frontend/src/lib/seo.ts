import type { Metadata } from "next";
import { SITE_URL } from "@/lib/siteUrl";
import { CHANNEL_URL } from "@/lib/videos";

// Page metadata and structured data for the public site.
//
// Every indexable page sets its own canonical through pageMetadata(). The root
// layout deliberately sets none: a layout's alternates are inherited by every
// page below it that does not set its own, so a canonical there would point
// the whole site at one URL.
//
// openGraph and twitter are replaced wholesale, not merged, when a page sets
// them (Next metadata merging is shallow), so pageMetadata() always writes the
// full set.

export const SITE_NAME = "Johanna Benchmarks";
const TITLE_SUFFIX = ` | ${SITE_NAME}`;
const MAX_TITLE = 65;

/** The person behind the site. The same @id is used on johannahendrix.com,
 * which is the node's home; both sites carry the full node. */
export const PERSON_ID = "https://www.johannahendrix.com/#person";
const WEBSITE_ID = `${SITE_URL}/#website`;

export const OG_SIZE = { width: 1200, height: 630 };

export type OgImage = { url: string; width: number; height: number; alt: string };

/** The site-wide card, for pages without their own. */
export const DEFAULT_OG_IMAGE: OgImage = {
  url: "/og/site",
  ...OG_SIZE,
  alt: "Johanna Benchmarks: LLM benchmark answers, scores and costs",
};

/** Cut at a word boundary so a description fits a search snippet. */
export function clip(text: string, max = 160): string {
  const s = text.replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max * 0.6))}…`;
}

export function pageMetadata(o: {
  /** Goes through the root layout's "%s | Johanna Benchmarks" template unless absoluteTitle. */
  title: string;
  absoluteTitle?: boolean;
  description: string;
  /** Canonical path, no query string. */
  path: string;
  image?: OgImage;
  /** Thin or tool pages: kept out of the index, links still followed. */
  noindex?: boolean;
  ogType?: "website" | "article" | "video.other" | "profile";
}): Metadata {
  const image = o.image ?? DEFAULT_OG_IMAGE;
  const description = clip(o.description);
  // Search results show about 65 characters of a title. When the page's own
  // title already fills that, the " | Johanna Benchmarks" suffix is dropped
  // rather than cutting off the part that names the page.
  const absolute = o.absoluteTitle || o.title.length + TITLE_SUFFIX.length > MAX_TITLE;
  return {
    title: absolute ? { absolute: o.title } : o.title,
    description,
    alternates: { canonical: o.path },
    openGraph: {
      type: o.ogType ?? "website",
      siteName: SITE_NAME,
      locale: "en_US",
      url: o.path,
      title: o.title,
      description,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: o.title,
      description,
      images: [image],
    },
    ...(o.noindex ? { robots: { index: false, follow: true } } : {}),
  };
}

/** Display name without the vendor prefix: "OpenAI: GPT-6 Astra" -> "GPT-6 Astra". */
export function modelDisplayName(catalogName: string | null | undefined, id: string): string {
  const name = catalogName?.replace(/^[^:]+:\s*/, "").trim();
  if (name) return name;
  const slash = id.indexOf("/");
  return slash === -1 ? id : id.slice(slash + 1);
}

// ─── JSON-LD ───────────────────────────────────────────────────────────────

// The showcase repo (johannahendrix-showcase, lib/structured-data.ts) carries the
// same node; keep the two in step.
export const PERSON_NODE = {
  "@type": "Person",
  "@id": PERSON_ID,
  name: "Johanna Hendrix",
  url: "https://www.johannahendrix.com",
  jobTitle: "Full-stack software developer",
  sameAs: [
    ...(CHANNEL_URL ? [CHANNEL_URL] : []),
    "https://www.youtube.com/channel/UCj1UTplMRa2oIfI323wOAyg",
    "https://www.linkedin.com/in/johannahendrix",
    "https://x.com/johannacodes",
  ],
};

export const WEBSITE_NODE = {
  "@type": "WebSite",
  "@id": WEBSITE_ID,
  url: SITE_URL,
  name: SITE_NAME,
  description:
    "LLM benchmark results from Johanna Hendrix's model-review videos: every model's answer, score, token count and cost.",
  inLanguage: "en-US",
  author: { "@id": PERSON_ID },
  publisher: { "@id": PERSON_ID },
};

/** Sitewide graph, rendered once in the root layout. */
export const SITE_GRAPH = {
  "@context": "https://schema.org",
  "@graph": [WEBSITE_NODE, PERSON_NODE],
};

/** Serialize for a <script type="application/ld+json">; "<" escaped per the Next guide. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/** Absolute URL for structured data, which (unlike metadata) has no metadataBase. */
export const absoluteUrl = (path: string) => (path.startsWith("http") ? path : `${SITE_URL}${path}`);
