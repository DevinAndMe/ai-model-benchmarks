"use client";

import { useEffect, useState } from "react";
import { YouTubeEmbed } from "./YouTubeEmbed";
import { PageActions } from "./PagePreview";
import { LivePageFrame } from "./LivePageFrame";
import { CopyButton } from "./CopyButton";
import { Markdown } from "./Markdown";

type ArtifactProps = {
  id: string;
  type: string;
  label?: string | null;
  url?: string | null;
  content?: string | null;
  mimeType?: string | null;
  metadata?: string | null;
};

function parseMeta(metadata: string | null | undefined): Record<string, unknown> {
  if (!metadata) return {};
  try {
    return JSON.parse(metadata) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function ArtifactViewer({
  artifact,
  textSize = "sm",
}: {
  artifact: ArtifactProps;
  /** "base" bumps text and code artifacts to body size for single-run reading
      views. Dense many-model screens (compare) stay on the "sm" default. */
  textSize?: "sm" | "base";
}) {
  const [expanded, setExpanded] = useState(false);
  const bodyText = textSize === "base" ? "text-base leading-relaxed" : "text-sm";

  switch (artifact.type) {
    case "youtube": {
      const meta = parseMeta(artifact.metadata);
      const videoId = typeof meta.videoId === "string" ? meta.videoId : "";
      if (!videoId) return null;
      const startSec = typeof meta.startSec === "number" ? meta.startSec : null;
      const endSec = typeof meta.endSec === "number" ? meta.endSec : null;
      return (
        <YouTubeEmbed
          videoId={videoId}
          startSec={startSec}
          endSec={endSec}
          label={artifact.label}
        />
      );
    }

    case "image":
      return <ImageArtifact artifact={artifact} />;

    case "video":
      return (
        <div className="rounded-lg overflow-hidden border border-zinc-700 bg-zinc-900">
          {artifact.label && (
            <div className="px-3 py-1.5 text-xs text-zinc-400 border-b border-zinc-700">
              {artifact.label}
            </div>
          )}
          <video
            src={artifact.url ?? undefined}
            controls
            className="w-full"
          />
        </div>
      );

    case "audio":
      return (
        <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-3">
          {artifact.label && (
            <div className="text-xs text-zinc-400 mb-2">{artifact.label}</div>
          )}
          <audio src={artifact.url ?? undefined} controls className="w-full" />
        </div>
      );

    case "iframe":
    case "html":
      return (
        <div className="rounded-lg overflow-hidden border border-zinc-700 bg-zinc-900">
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-zinc-700">
            <span className="text-xs text-zinc-400 truncate">
              {artifact.label ?? "Interactive preview"}
            </span>
            <div className="flex shrink-0 items-center gap-2">
              {/* A stored page is a file you may want to open properly or keep —
                  admin-only, and only when we hold the source (an `iframe`
                  artifact is a remote URL with nothing local to hand over). */}
              {artifact.content && (
                <PageActions
                  html={artifact.content}
                  title={artifact.label ?? "Preview"}
                  model={artifact.label ?? "page"}
                />
              )}
              <button
                onClick={() => setExpanded(!expanded)}
                className="text-xs text-blue-400 hover:text-blue-300"
              >
                {expanded ? "Collapse" : "Expand"}
              </button>
            </div>
          </div>
          {/* sandbox WITHOUT allow-same-origin: artifact HTML can come from model
              output or external ingest. allow-scripts + allow-same-origin together
              is spec-defined as effectively unsandboxed (the frame could reach the
              parent origin and call admin APIs / read storage). Dropping
              allow-same-origin keeps scripts running but in a null origin.
              LivePageFrame keeps exactly that sandbox and adds the click-to-run
              slot and the blob: source that a null-origin frame needs to know how
              big it is. */}
          <LivePageFrame
            html={artifact.content}
            src={artifact.url}
            title={artifact.label ?? "Preview"}
            heightClass={expanded ? "h-[80vh]" : "h-64"}
            label={artifact.label}
          />
        </div>
      );

    case "code":
      return (
        <div className="rounded-lg overflow-hidden border border-zinc-700 bg-zinc-900">
          {artifact.label && (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-zinc-400 border-b border-zinc-700">
              <span className="truncate">{artifact.label}</span>
              <CopyButton text={artifact.content ?? ""} title="Copy this snippet" />
            </div>
          )}
          <pre className={`p-4 ${bodyText} overflow-x-auto text-zinc-300 max-h-96`}>
            <code>{artifact.content ?? artifact.url}</code>
          </pre>
        </div>
      );

    default:
      // A text artifact that says it is Markdown renders as Markdown — the
      // agent-run reports (judge, checks, transcript) are written that way.
      // Everything else stays verbatim, which is what a model's raw text needs.
      if (artifact.mimeType === "text/markdown" && artifact.content) {
        return (
          <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-4">
            {artifact.label && <div className="text-xs text-zinc-400 mb-2">{artifact.label}</div>}
            <div className={`${bodyText} text-zinc-300 max-h-[32rem] overflow-y-auto`}>
              <Markdown>{artifact.content}</Markdown>
            </div>
          </div>
        );
      }
      return (
        <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-4">
          {artifact.label && (
            <div className="text-xs text-zinc-400 mb-2">{artifact.label}</div>
          )}
          <p className={`${bodyText} text-zinc-300 whitespace-pre-wrap`}>
            {artifact.content ?? artifact.url}
          </p>
        </div>
      );
  }
}

function ImageArtifact({ artifact }: { artifact: ArtifactProps }) {
  const [lightbox, setLightbox] = useState(false);

  useEffect(() => {
    if (!lightbox) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setLightbox(false);
    }
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [lightbox]);

  const src = artifact.url ?? undefined;
  const alt = artifact.label ?? "Generated image";

  return (
    <>
      <div className="rounded-lg overflow-hidden border border-zinc-700 bg-zinc-900">
        {artifact.label && (
          <div className="px-3 py-1.5 text-xs text-zinc-400 border-b border-zinc-700">
            {artifact.label}
          </div>
        )}
        <button
          type="button"
          onClick={() => setLightbox(true)}
          className="block w-full cursor-zoom-in"
          aria-label="Enlarge image"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={alt} className="w-full h-auto" />
        </button>
      </div>

      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 cursor-zoom-out"
          onClick={() => setLightbox(false)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={alt}
            className="max-h-full max-w-full object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>
  );
}
