// Shared pieces for the `loading.tsx` files. These are Server Components with
// no state — they exist to hold the shape of the page still while its data is
// fetched, so a navigation reads as "arriving" rather than "frozen".
//
// Deliberately approximate. A skeleton that matches the final layout to the
// pixel is a second copy of that layout to maintain; what matters is that the
// page does not jump when the real content lands.

export function Bar({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-zinc-800/70 ${className}`} />;
}

/** Title + blurb + the stats row every benchmark-ish page opens with. */
export function HeaderSkeleton() {
  return (
    <div className="mb-8">
      <Bar className="h-9 w-72" />
      <Bar className="mt-3 h-4 w-full max-w-2xl" />
      <div className="mt-5 flex items-center gap-6">
        <Bar className="h-4 w-28" />
        <Bar className="h-4 w-20" />
        <Bar className="h-4 w-32" />
      </div>
    </div>
  );
}

/** A stand-in grid for the ratings matrix and the other wide tables. */
export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="rounded-lg border border-zinc-800">
      <div className="flex gap-4 border-b border-zinc-800 p-3">
        <Bar className="h-4 w-48" />
        {Array.from({ length: 5 }).map((_, i) => (
          <Bar key={i} className="h-4 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 border-b border-zinc-900 p-3 last:border-0">
          <Bar className="h-4 w-48" />
          {Array.from({ length: 5 }).map((_, i) => (
            <Bar key={i} className="h-7 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Stacked cards — the challenge list, the run list, the model list. */
export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="rounded-lg border border-zinc-800 p-4">
          <Bar className="h-5 w-1/3" />
          <Bar className="mt-3 h-3 w-2/3" />
          <div className="mt-4 flex gap-2">
            <Bar className="h-6 w-24" />
            <Bar className="h-6 w-20" />
            <Bar className="h-6 w-16" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** The page shell the skeletons sit in — same max width and padding as the
    real pages, so the header does not shift when the content arrives. */
export function PageSkeleton({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">{children}</div>
  );
}
