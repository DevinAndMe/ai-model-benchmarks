"use client";

import { Suspense, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { RoundEntrants } from "./RoundEntrants";

// A visitor arriving from a video page carries ?v=<youtubeId>: that video's
// card goes first and its models are ringed. The round page itself is cached
// once for every visitor (ISR), so the query string is read here in the
// browser instead of on the server. Each Suspense fallback is the same content
// in its default order, so the cached HTML is complete without JavaScript.

function useFromVideo(): string | null {
  return useSearchParams().get("v");
}

type VideoItem = { youtubeId: string; card: ReactNode };

function VideoGrid({ items, fromVideo }: { items: VideoItem[]; fromVideo: string | null }) {
  const current = items.find((i) => i.youtubeId === fromVideo) ?? null;
  const ordered = current ? [current, ...items.filter((i) => i !== current)] : items;
  return (
    <>
      {items.length > 1 && (
        <p className="mb-3 text-xs text-zinc-500">
          Rounds stay open: later videos added their new models to this one.
          {current && " The video you came from is first, and its models are ringed below."}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {ordered.slice(0, 6).map((i) => (
          <div key={i.youtubeId}>{i.card}</div>
        ))}
      </div>
      {ordered.length > 6 && (
        <details className="mt-3">
          <summary className="cursor-pointer select-none text-sm text-blue-400 hover:text-blue-300">
            {ordered.length - 6} more video{ordered.length - 6 === 1 ? "" : "s"}
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {ordered.slice(6).map((i) => (
              <div key={i.youtubeId}>{i.card}</div>
            ))}
          </div>
        </details>
      )}
    </>
  );
}

function VideoGridFromQuery({ items }: { items: VideoItem[] }) {
  return <VideoGrid items={items} fromVideo={useFromVideo()} />;
}

export function RoundVideos({ items }: { items: VideoItem[] }) {
  return (
    <Suspense fallback={<VideoGrid items={items} fromVideo={null} />}>
      <VideoGridFromQuery items={items} />
    </Suspense>
  );
}

type EntrantsProps = Omit<Parameters<typeof RoundEntrants>[0], "highlightModels"> & {
  /** youtubeId -> the models that video is about. */
  videoModels: Record<string, string[]>;
};

function EntrantsFromQuery({ videoModels, ...rest }: EntrantsProps) {
  const v = useFromVideo();
  const highlight = ((v && videoModels[v]) || []).map((m) => m.replace(/:free$/, ""));
  return <RoundEntrants {...rest} highlightModels={highlight} />;
}

export function RoundEntrantsFromVideo(props: EntrantsProps) {
  const { videoModels: _unused, ...rest } = props;
  void _unused;
  return (
    <Suspense fallback={<RoundEntrants {...rest} />}>
      <EntrantsFromQuery {...props} />
    </Suspense>
  );
}
