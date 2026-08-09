"use client";

// The way back out of the run-not-found card.
//
// not-found.tsx receives no props, so the benchmark slug has to come from the
// path — and reading the path means a client hook. Isolated here so the
// not-found boundary itself stays a Server Component.

import Link from "next/link";
import { usePathname } from "next/navigation";

export function RunNotFoundLinks() {
  // /benchmarks/<slug>/runs/<id>
  const slug = usePathname().split("/")[2] ?? "";

  if (!slug) {
    return (
      <Link
        href="/"
        className="inline-flex items-center rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors"
      >
        Home
      </Link>
    );
  }

  return (
    <>
      <Link
        href={`/benchmarks/${slug}`}
        className="inline-flex items-center rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors"
      >
        Back to ratings
      </Link>
      <Link
        href={`/benchmarks/${slug}/challenges`}
        className="text-sm text-zinc-400 hover:text-zinc-200 transition-colors"
      >
        Challenges
      </Link>
      <Link
        href={`/benchmarks/${slug}/runs`}
        className="text-sm text-zinc-400 hover:text-zinc-200 transition-colors"
      >
        All published runs
      </Link>
    </>
  );
}
