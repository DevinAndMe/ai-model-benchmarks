import { Coffee } from "lucide-react";
import { isAdminMode } from "@/lib/adminMode";
import { COFFEE_URL, X_HANDLE, X_URL } from "@/lib/videos";

// Home page notice, public site only: new model reviews are slowing down, with
// the two ways to ask for more. Not rendered in admin mode, where the home page
// ends up on camera.
export function ReviewPaceNotice() {
  if (isAdminMode()) return null;
  return (
    <section className="mb-10 rounded-lg border border-amber-500/30 bg-amber-500/5 p-5">
      <h2 className="text-lg font-semibold text-amber-200">Fewer model reviews for now</h2>
      <p className="mt-1 max-w-3xl text-sm text-zinc-300">
        The model-review videos haven&apos;t reached many viewers, so I plan to make fewer of them
        for a while. I enjoyed making them, and every round and answer recorded so far stays on
        this site. If you&apos;d like to see more reviews, follow me on X or buy me a coffee.
        Either one tells me to keep going.
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <a
          href={COFFEE_URL}
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-2 rounded-md bg-amber-400 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-amber-300 transition-colors"
        >
          <Coffee className="h-4 w-4" />
          Buy me a coffee
        </a>
        <a
          href={X_URL}
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-2 rounded-md border border-zinc-700 bg-zinc-800 px-4 py-2 text-sm font-medium text-zinc-100 hover:bg-zinc-700 transition-colors"
        >
          Follow {X_HANDLE} on X
        </a>
      </div>
    </section>
  );
}
