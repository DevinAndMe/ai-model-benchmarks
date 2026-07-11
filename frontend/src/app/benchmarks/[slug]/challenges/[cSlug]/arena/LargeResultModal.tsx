"use client";

import { useEffect, useState } from "react";
import { X, ChevronLeft } from "lucide-react";
import { ModelBadge } from "@/components/ModelBadge";
import { Markdown } from "@/components/Markdown";
import { BlindBadge } from "./ArenaBits";
import type { RunResult } from "./arenaShared";

// Big, TV-readable view of a single model's answer. Opens over everything.
// `displayName` set = blind mode (identity + cost/provider hidden).
export function LargeResultModal({
  model,
  result,
  frameUrl,
  onClose,
  displayName = null,
}: {
  model: string;
  result: RunResult;
  frameUrl: string | null;
  onClose: () => void;
  displayName?: string | null;
}) {
  const blind = displayName !== null;
  // When true, the input frame temporarily takes over the whole modal (Back
  // returns to the answer). Not a nested modal — just a swapped-in view, so the
  // answer's scroll position is preserved underneath.
  const [frameZoomed, setFrameZoomed] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Esc backs out of the enlarged frame first, then closes the modal.
      if (frameZoomed) setFrameZoomed(false);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, frameZoomed]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/85 p-4 sm:p-8" onClick={onClose}>
      <div
        className="relative mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-zinc-800 px-6 py-4">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            {/* zoom (not scale) so the enlarged badge reserves real layout width
                and doesn't overlap the timing/cost text beside it. */}
            <div className="origin-left" style={{ zoom: 1.25 }}>
              {blind ? <BlindBadge label={displayName} /> : <ModelBadge model={model} />}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-sm text-zinc-400">
              {result.durationMs != null && <span>{(result.durationMs / 1000).toFixed(1)}s</span>}
              {!blind && typeof result.costUsd === "number" && (
                <span className="text-emerald-400">${result.costUsd.toFixed(4)}</span>
              )}
              {result.usage && (
                <span>
                  {result.usage.totalTokens.toLocaleString()} tokens
                  {result.usage.reasoningTokens > 0 &&
                    ` · ${result.usage.reasoningTokens.toLocaleString()} reasoning`}
                </span>
              )}
              {!blind && result.provider && <span>via {result.provider}</span>}
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-2 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            aria-label="Close"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 gap-6 overflow-y-auto p-6">
          {frameUrl && (
            <button
              type="button"
              onClick={() => setFrameZoomed(true)}
              title="Click to enlarge the frame"
              className="hidden h-fit shrink-0 cursor-zoom-in lg:block"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={frameUrl}
                alt="Input frame"
                className="w-64 rounded-md border border-zinc-800 transition hover:border-zinc-600"
              />
            </button>
          )}
          {/* Large, high-contrast text so it's legible from across the room. */}
          <div className="min-w-0 flex-1 text-lg leading-relaxed text-zinc-100 [&_h3]:text-2xl [&_h2]:text-2xl [&_strong]:text-white">
            {result.images && result.images.length > 0 && (
              <div className={`grid gap-3 mb-4 ${result.images.length > 1 ? "grid-cols-2" : ""}`}>
                {result.images.map((url) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={url}
                    src={url}
                    alt="Model output"
                    className="w-full rounded-lg border border-zinc-800"
                  />
                ))}
              </div>
            )}
            {result.audio &&
              result.audio.map((url) => (
                <audio key={url} src={url} controls className="mb-4 w-full" />
              ))}
            <Markdown>{result.text ?? ""}</Markdown>
          </div>
        </div>

        {/* Ad-hoc enlarged frame — fills the modal so it's verifiable against the
            model's read-out. Not a nested modal; Back (or Esc) returns to the
            answer with its scroll intact. */}
        {frameZoomed && frameUrl && (
          <div className="absolute inset-0 z-10 flex flex-col bg-zinc-950 p-4">
            <div className="mb-3 flex shrink-0 items-center justify-between gap-4">
              <span className="text-sm font-medium text-zinc-300">Input frame</span>
              <button
                onClick={() => setFrameZoomed(false)}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-200 hover:bg-zinc-800 hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" /> Back
              </button>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={frameUrl}
                alt="Input frame (enlarged)"
                className="max-h-full max-w-full rounded-lg object-contain"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
