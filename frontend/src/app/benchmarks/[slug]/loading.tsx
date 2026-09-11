import { HeaderSkeleton, PageSkeleton, TableSkeleton } from "@/components/Skeleton";

// Covers the benchmark overview AND, by inheritance, every child route under
// /benchmarks/[slug] that does not ship its own loading.tsx.
export default function Loading() {
  return (
    <PageSkeleton>
      <HeaderSkeleton />
      <TableSkeleton rows={8} />
    </PageSkeleton>
  );
}
