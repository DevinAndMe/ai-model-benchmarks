import { Bar, HeaderSkeleton, ListSkeleton, PageSkeleton } from "@/components/Skeleton";

// The detail page grows with the round: stream-audit-consultant carries 104
// runs and renders a 314KB document. This is the screen the "click a challenge
// and nothing happens" complaint was actually about.
export default function Loading() {
  return (
    <PageSkeleton>
      <HeaderSkeleton />
      <Bar className="mb-6 h-40 w-full" />
      <Bar className="mb-3 h-5 w-40" />
      <ListSkeleton rows={6} />
    </PageSkeleton>
  );
}
