import { VideoCard } from "@/components/VideoCard";
import type { Video } from "@/lib/videos";

// A row of video cards: a horizontal scroller on phones (so four videos take
// one card's height instead of four screens), a grid from 640 px up.
export function VideoStrip({ videos, columns = 4 }: { videos: Video[]; columns?: 3 | 4 }) {
  return (
    <div
      className={`-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 ${
        columns === 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-3 lg:grid-cols-4"
      }`}
    >
      {videos.map((v) => (
        <div key={v.youtubeId} className="w-56 shrink-0 snap-start sm:w-auto">
          <VideoCard video={v} compact />
        </div>
      ))}
    </div>
  );
}
