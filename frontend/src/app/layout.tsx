import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { Nav } from "@/components/Nav";
import { prisma } from "@/lib/db";
import { NavProgress } from "@/components/NavProgress";
import "./globals.css";
import { SITE_URL } from "@/lib/siteUrl";
import { SiteFooter } from "@/components/SiteFooter";
import { DEFAULT_OG_IMAGE, SITE_GRAPH, SITE_NAME, jsonLd } from "@/lib/seo";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const DESCRIPTION =
  "LLM benchmark results from the model-review videos: every model's answer, score, token count and cost.";

// No alternates.canonical here: every page below would inherit it. Pages set
// their own through pageMetadata() in lib/seo.ts.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_NAME, template: `%s | ${SITE_NAME}` },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  authors: [{ name: "Johanna Hendrix", url: "https://www.johannahendrix.com" }],
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "en_US",
    title: SITE_NAME,
    description: DESCRIPTION,
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_NAME,
    description: DESCRIPTION,
    images: [DEFAULT_OG_IMAGE],
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // The header's benchmark name and color (Nav.tsx).
  const benchmarks = await prisma.benchmark.findMany({ select: { slug: true, title: true, color: true } });
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased dark`}
    >
      <body className="min-h-full flex flex-col bg-zinc-950 text-zinc-100">
        {/* WebSite + Person: ties this site, johannahendrix.com and the YouTube
            channel to one person for search engines. */}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(SITE_GRAPH) }} />
        {/* Suspense because NavProgress reads useSearchParams. It renders
            nothing but a 2px bar, so an empty fallback costs nothing. */}
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <Nav benchmarks={benchmarks} />
        <main className="flex-1">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
