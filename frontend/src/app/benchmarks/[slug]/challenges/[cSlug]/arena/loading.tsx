import { Bar, PageSkeleton } from "@/components/Skeleton";

// The heaviest route in the app by a distance: restoring the 24-model
// cybertruck round ships a 1.8MB RSC payload. Columns, because that is what
// the arena is.
export default function Loading() {
  return (
    <PageSkeleton>
      <Bar className="h-8 w-96" />
      <Bar className="mt-3 h-4 w-64" />
      <div className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="rounded-lg border border-zinc-800 p-3">
            <Bar className="h-4 w-3/4" />
            <Bar className="mt-3 h-32 w-full" />
            <Bar className="mt-2 h-3 w-1/2" />
          </div>
        ))}
      </div>
    </PageSkeleton>
  );
}
