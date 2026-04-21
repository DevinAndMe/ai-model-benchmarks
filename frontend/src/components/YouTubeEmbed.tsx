"use client";

import { ExternalLink } from "lucide-react";
import { formatTimestamp, youtubeEmbedUrl, youtubeWatchUrl } from "@/lib/youtube";

type Props = {
  videoId: string;
  startSec?: number | null;
  endSec?: number | null;
  label?: string | null;
};

export function YouTubeEmbed({ videoId, startSec, endSec, label }: Props) {
  const src = youtubeEmbedUrl(videoId, startSec, endSec);
  const watchUrl = youtubeWatchUrl(videoId, startSec);

  return (
    <div className="rounded-lg overflow-hidden border border-zinc-700 bg-zinc-900">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-zinc-700">
        <span className="text-xs text-zinc-400 truncate">
          {label ?? "YouTube video"}
          {startSec != null && endSec != null ? (
            <span className="ml-2 font-mono text-zinc-500">
              {formatTimestamp(startSec)}–{formatTimestamp(endSec)}
            </span>
          ) : startSec != null ? (
            <span className="ml-2 font-mono text-zinc-500">from {formatTimestamp(startSec)}</span>
          ) : null}
        </span>
        <a
          href={watchUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300"
        >
          Open in YouTube
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>
      <div className="relative w-full" style={{ paddingTop: "56.25%" }}>
        <iframe
          src={src}
          title={label ?? "YouTube video"}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          className="absolute inset-0 w-full h-full border-0"
        />
      </div>
    </div>
  );
}
