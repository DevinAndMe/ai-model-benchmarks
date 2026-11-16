import Link from "next/link";
import { SearchX } from "lucide-react";

// The site-wide 404, in the site's own layout and fonts. Pages call notFound()
// for a missing benchmark, challenge, round, model or video; this is what the
// visitor sees, with the three ways back in.
export const metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6 lg:px-8">
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-8 text-center">
        <SearchX className="mx-auto h-8 w-8 text-zinc-600" />
        <h1 className="mt-4 text-xl font-semibold">Page not found</h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-400">
          Nothing is published at this address. The link may be mistyped, or the page may have been removed.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3 text-sm">
          {[
            { href: "/", label: "Home" },
            { href: "/videos", label: "Videos" },
            { href: "/models", label: "Models" },
          ].map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-zinc-300 hover:bg-zinc-800 hover:text-white"
            >
              {l.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
