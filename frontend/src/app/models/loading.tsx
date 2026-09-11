import { HeaderSkeleton, ListSkeleton, PageSkeleton } from "@/components/Skeleton";

// 694 rows in OpenRouterModel, and the list page was measured at ~1.2s warm.
export default function Loading() {
  return (
    <PageSkeleton>
      <HeaderSkeleton />
      <ListSkeleton rows={10} />
    </PageSkeleton>
  );
}
