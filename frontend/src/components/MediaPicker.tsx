"use client";

import { useState } from "react";
import { Upload, Video, Trash2, Loader2 } from "lucide-react";
import { uploadFileViaMultipart } from "@/lib/uploadMultipart";
import { parseTimestamp, parseYouTubeUrl } from "@/lib/youtube";

export type MediaItem =
  | {
      kind: "upload";
      type: "image" | "video" | "audio" | "other";
      url: string;
      label?: string;
      mimeType?: string;
      sizeBytes?: number;
    }
  | {
      kind: "youtube";
      type: "youtube";
      videoId: string;
      startSec: number | null;
      endSec: number | null;
      label?: string;
    };

export type PickerArtifact = {
  type: string;
  url?: string | null;
  label?: string | null;
  mimeType?: string | null;
  sizeBytes?: number | null;
  metadata?: Record<string, unknown> | null;
};

export function toArtifact(m: MediaItem): PickerArtifact {
  if (m.kind === "youtube") {
    return {
      type: "youtube",
      label: m.label ?? null,
      metadata: { videoId: m.videoId, startSec: m.startSec, endSec: m.endSec },
    };
  }
  return {
    type: m.type,
    url: m.url,
    label: m.label ?? null,
    mimeType: m.mimeType ?? null,
    sizeBytes: m.sizeBytes ?? null,
  };
}

function inferUploadType(mime: string): "image" | "video" | "audio" | "other" {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "other";
}

type Props = {
  items: MediaItem[];
  onChange: (items: MediaItem[]) => void;
  uploadPrefix?: string;
  title?: string;
  hint?: string;
};

export function MediaPicker({ items, onChange, uploadPrefix, title, hint }: Props) {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // YouTube form state
  const [ytUrl, setYtUrl] = useState("");
  const [ytStart, setYtStart] = useState("");
  const [ytEnd, setYtEnd] = useState("");
  const [ytLabel, setYtLabel] = useState("");

  async function onFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setError(null);
    setUploading(true);
    try {
      const next: MediaItem[] = [...items];
      for (const file of Array.from(files)) {
        setProgress(0);
        const result = await uploadFileViaMultipart(file, {
          prefix: uploadPrefix,
          onProgress: setProgress,
        });
        next.push({
          kind: "upload",
          type: inferUploadType(result.mimeType),
          url: result.publicUrl,
          label: result.fileName,
          mimeType: result.mimeType,
          sizeBytes: result.sizeBytes,
        });
        onChange(next);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      setProgress(0);
      e.target.value = "";
    }
  }

  function addYouTube() {
    setError(null);
    const parsed = parseYouTubeUrl(ytUrl);
    if (!parsed) {
      setError("Not a recognizable YouTube URL");
      return;
    }
    const startSec = ytStart ? parseTimestamp(ytStart) : parsed.startSec;
    const endSec = ytEnd ? parseTimestamp(ytEnd) : null;
    if (ytStart && startSec === null) {
      setError("Start time must be like '90', '1m30s', or '1h2m'");
      return;
    }
    if (ytEnd && endSec === null) {
      setError("End time must be like '90', '1m30s', or '1h2m'");
      return;
    }
    onChange([
      ...items,
      {
        kind: "youtube",
        type: "youtube",
        videoId: parsed.videoId,
        startSec: startSec ?? null,
        endSec: endSec ?? null,
        label: ytLabel.trim() || undefined,
      },
    ]);
    setYtUrl("");
    setYtStart("");
    setYtEnd("");
    setYtLabel("");
  }

  function removeAt(i: number) {
    onChange(items.filter((_, idx) => idx !== i));
  }

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
      <div>
        <div className="text-sm font-medium text-zinc-200">{title ?? "Media"}</div>
        {hint && <div className="text-xs text-zinc-500 mt-0.5">{hint}</div>}
      </div>

      {error && (
        <div className="rounded-md bg-red-500/10 border border-red-500/30 p-2 text-xs text-red-400">
          {error}
        </div>
      )}

      {/* Existing items */}
      {items.length > 0 && (
        <ul className="space-y-1.5">
          {items.map((m, i) => (
            <li
              key={i}
              className="flex items-center justify-between gap-2 rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs"
            >
              <span className="flex items-center gap-2 min-w-0 truncate">
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono uppercase text-zinc-400">
                  {m.type}
                </span>
                <span className="truncate text-zinc-300">
                  {m.kind === "youtube"
                    ? `youtu.be/${m.videoId}${m.startSec != null ? ` @ ${m.startSec}s` : ""}${m.endSec != null ? `–${m.endSec}s` : ""}${m.label ? ` · ${m.label}` : ""}`
                    : m.label ?? m.url}
                </span>
              </span>
              <button
                type="button"
                onClick={() => removeAt(i)}
                className="text-zinc-500 hover:text-red-400"
                aria-label="Remove"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Upload */}
      <div className="flex items-center gap-3">
        <label className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-700 cursor-pointer">
          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
          {uploading ? `Uploading ${Math.round(progress * 100)}%` : "Upload file(s)"}
          <input
            type="file"
            multiple
            className="hidden"
            disabled={uploading}
            onChange={onFiles}
          />
        </label>
        <span className="text-xs text-zinc-500">PNG/JPG/MP4/WebM/etc. Goes to S3.</span>
      </div>

      {/* YouTube */}
      <div className="rounded-md border border-zinc-800 bg-zinc-900 p-3 space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
          <Video className="h-3.5 w-3.5 text-red-400" />
          Add YouTube video
        </div>
        <input
          type="url"
          value={ytUrl}
          onChange={(e) => setYtUrl(e.target.value)}
          placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
          className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
        />
        <div className="grid grid-cols-3 gap-2">
          <input
            type="text"
            value={ytStart}
            onChange={(e) => setYtStart(e.target.value)}
            placeholder="Start (e.g. 1m30s)"
            className="rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
          />
          <input
            type="text"
            value={ytEnd}
            onChange={(e) => setYtEnd(e.target.value)}
            placeholder="End (e.g. 3m15s)"
            className="rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
          />
          <input
            type="text"
            value={ytLabel}
            onChange={(e) => setYtLabel(e.target.value)}
            placeholder="Label (optional)"
            className="rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={addYouTube}
          disabled={!ytUrl}
          className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-600 disabled:opacity-50"
        >
          Add video
        </button>
      </div>
    </div>
  );
}
