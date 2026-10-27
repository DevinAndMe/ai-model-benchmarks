import { notFound } from "next/navigation";
import { isAdminMode } from "@/lib/adminMode";
import { loadRecentRoundReviews } from "@/lib/recentRoundReviews";
import { RecentRoundReviews } from "@/components/RecentRoundReviews";

export const dynamic = "force-dynamic";

// Every recent Round Review, newest first, including queued and failed ones.
// Admin-only like the decks it links to; stripped from the public deploy.

const PAGE_SIZE = 100;

export default async function ReviewsPage() {
  if (!isAdminMode()) notFound();
  const reviews = await loadRecentRoundReviews(PAGE_SIZE);

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8">
      <RecentRoundReviews reviews={reviews} showAll />
      {reviews.length === 0 && <p className="text-sm text-zinc-500">No round reviews yet.</p>}
      {reviews.length === PAGE_SIZE && (
        <p className="text-xs text-zinc-500">Showing the newest {PAGE_SIZE}.</p>
      )}
    </div>
  );
}
