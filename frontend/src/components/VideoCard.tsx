import Link from "next/link";
import { formatDuration, youtubeThumb, type Video } from "@/lib/videos";
import { videoPath } from "@/lib/urls";

// A YouTube video as a card: thumbnail, title, date. Links to the video's page
// here (/videos/<slug>), which embeds it and lists its rounds.
// The thumbnail is YouTube's own, loaded by the visitor's browser.
export function VideoCard({ video, compact = false }: { video: Video; compact?: boolean }) {
  const date = new Date(video.publishedAt + "T12:00:00").toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  return (
    <Link
      href={videoPath(video)}
      className="group block overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900/60 hover:border-zinc-600"
    >
      <div className="relative aspect-video bg-zinc-800">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={youtubeThumb(video.youtubeId)}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
        />
        {video.durationSec > 0 && (
          <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums">
            {formatDuration(video.durationSec)}
          </span>
        )}
      </div>
      <div className={compact ? "p-2.5" : "p-3"}>
        <p
          className={`font-medium text-zinc-100 group-hover:text-white ${
            compact ? "line-clamp-2 text-sm" : "line-clamp-2"
          }`}
        >
          {video.title}
        </p>
        <p className="mt-1 text-xs text-zinc-500">{date}</p>
      </div>
    </Link>
  );
}
