import { HeaderSkeleton, ListSkeleton, PageSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <PageSkeleton>
      <HeaderSkeleton />
      <ListSkeleton rows={8} />
    </PageSkeleton>
  );
}
