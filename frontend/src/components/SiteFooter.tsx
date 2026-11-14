import Link from "next/link";
import { isAdminMode } from "@/lib/adminMode";
import { CHANNEL_HANDLE, CHANNEL_URL, COFFEE_URL, X_HANDLE, X_URL } from "@/lib/videos";

// Public site only: every page links to the channel, the video list, X and
// Buy Me a Coffee (the last two in the footer's gray, right-aligned). Not
// rendered in admin mode, where pages end up on camera.
export function SiteFooter() {
  if (isAdminMode()) return null;
  return (
    <footer className="mt-16 border-t border-zinc-800 bg-zinc-950">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-6 text-sm text-zinc-500 sm:px-6 lg:px-8">
        <span>Benchmarks from the model-review videos on YouTube.</span>
        {CHANNEL_URL && (
          <a href={CHANNEL_URL} target="_blank" rel="noopener" className="text-zinc-300 hover:text-white">
            {CHANNEL_HANDLE}
          </a>
        )}
        <Link href="/videos" className="text-zinc-300 hover:text-white">
          All videos
        </Link>
        <span className="flex gap-x-4 sm:ml-auto">
          <a href={X_URL} target="_blank" rel="noopener" className="hover:text-zinc-300">
            {X_HANDLE} on X
          </a>
          <a href={COFFEE_URL} target="_blank" rel="noopener" className="hover:text-zinc-300">
            Buy me a coffee
          </a>
        </span>
      </div>
    </footer>
  );
}
