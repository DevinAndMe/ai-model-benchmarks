import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { Nav } from "@/components/Nav";
import { NavProgress } from "@/components/NavProgress";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Johanna Benchmarks",
  description: "LLM model benchmarking and comparison platform",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased dark`}
    >
      <body className="min-h-full flex flex-col bg-zinc-950 text-zinc-100">
        {/* Suspense because NavProgress reads useSearchParams. It renders
            nothing but a 2px bar, so an empty fallback costs nothing. */}
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <Nav />
        <main className="flex-1">{children}</main>
      </body>
    </html>
  );
}
