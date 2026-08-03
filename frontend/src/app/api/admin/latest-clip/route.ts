import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { adminGate } from "@/lib/adminGuard";
import { storeBuffer } from "@/lib/s3";
import { mediaKindOf } from "@/lib/mediaInput";
import { devLog } from "@/lib/devLog";

export const dynamic = "force-dynamic";

// "Grab the clip I just recorded" — the one-button path from Game Bar to a
// fan-out. Recording a clip and then hand-navigating a file dialog to it is the
// slowest part of the loop, and the browser can't be relied on to reopen the
// right folder (that's an OS/Chrome behaviour, not something a page controls).
//
// Only possible because this app runs locally in dev mode: the server and the
// recordings are on the same machine. The public deploy has no such folder and
// this route is stripped from it anyway (admin-gated).
//
// **The directory is server-configured and never client-supplied.** A path from
// the request body would turn this into "read any file on the box and publish
// it to a public S3 bucket", which is not a thing this app should be able to do
// even locally.

const WATCHED_EXTS = new Set([
  ".mp4", ".mov", ".webm", ".mkv", ".m4v", ".mpeg", ".mpg", ".avi",
  ".mp3", ".wav", ".m4a", ".aac", ".ogg", ".opus", ".flac",
]);

const CONTENT_TYPES: Record<string, string> = {
  ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm",
  ".mkv": "video/x-matroska", ".m4v": "video/mp4", ".mpeg": "video/mpeg",
  ".mpg": "video/mpeg", ".avi": "video/x-msvideo",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4",
  ".aac": "audio/aac", ".ogg": "audio/ogg", ".opus": "audio/ogg",
  ".flac": "audio/flac",
};

// Windows' Game Bar writes here by default. Override with CLIP_SOURCE_DIR when
// recording somewhere else (OBS, a different drive).
function clipDir(): string {
  return process.env.CLIP_SOURCE_DIR || path.join(os.homedir(), "Videos", "Screen Recordings");
}

// A clip big enough to be a full session recording rather than the few-second
// grab this is for. Refusing is friendlier than silently uploading a gigabyte.
const MAX_CLIP_BYTES = 512 * 1024 * 1024;

// A file still being written (Game Bar finalizing the MP4) has a very recent
// mtime and a size that's still moving. Uploading mid-write yields a truncated
// or unplayable clip, so wait until it has settled.
const SETTLE_MS = 1500;

type Found = { fullPath: string; name: string; size: number; modifiedAt: Date };

async function newestClip(dir: string): Promise<Found | null> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  let best: Found | null = null;

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!WATCHED_EXTS.has(path.extname(entry.name).toLowerCase())) continue;
    const fullPath = path.join(dir, entry.name);
    const stat = await fs.stat(fullPath);
    if (!best || stat.mtime > best.modifiedAt) {
      best = { fullPath, name: entry.name, size: stat.size, modifiedAt: stat.mtime };
    }
  }
  return best;
}

// GET — what *would* be grabbed, without uploading. Lets the button name the
// take ("Screen Recording … · 8s ago") so it's obvious on camera which file is
// about to go out.
export async function GET() {
  const denied = adminGate();
  if (denied) return denied;

  const dir = clipDir();
  try {
    const found = await newestClip(dir);
    if (!found) return NextResponse.json({ dir, clip: null });
    return NextResponse.json({
      dir,
      clip: {
        fileName: found.name,
        sizeBytes: found.size,
        modifiedAt: found.modifiedAt.toISOString(),
        kind: mediaKindOf(found.name),
      },
    });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return NextResponse.json({ dir, clip: null, missingDir: true });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not read the recordings folder" },
      { status: 500 }
    );
  }
}

// POST — grab it: read the newest file and push it to S3, returning the same
// shape the browser upload path produces, so the Arena treats both identically.
export async function POST() {
  const denied = adminGate();
  if (denied) return denied;

  const dir = clipDir();
  let found: Found | null;
  try {
    found = await newestClip(dir);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") {
      return NextResponse.json(
        { error: `No recordings folder at ${dir}. Set CLIP_SOURCE_DIR to point at yours.` },
        { status: 404 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not read the recordings folder" },
      { status: 500 }
    );
  }

  if (!found) {
    return NextResponse.json(
      { error: `No video or audio files in ${dir}.` },
      { status: 404 }
    );
  }
  if (found.size > MAX_CLIP_BYTES) {
    return NextResponse.json(
      {
        error: `"${found.name}" is ${(found.size / 1024 / 1024).toFixed(0)} MB — too big to grab. Trim it first, or pick it manually.`,
      },
      { status: 413 }
    );
  }

  // Guard against grabbing a recording that's still being flushed to disk.
  if (Date.now() - found.modifiedAt.getTime() < SETTLE_MS) {
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    const after = await fs.stat(found.fullPath);
    if (after.size !== found.size) {
      return NextResponse.json(
        { error: `"${found.name}" is still being written. Stop the recording, then grab it.` },
        { status: 409 }
      );
    }
  }

  const ext = path.extname(found.name).toLowerCase();
  const contentType = CONTENT_TYPES[ext] ?? "application/octet-stream";
  const buffer = await fs.readFile(found.fullPath);
  const stored = await storeBuffer(buffer, "arena-clips", found.name, contentType);

  devLog.info("latest-clip", `grabbed ${found.name} → ${stored.key}`, {
    sizeBytes: stored.sizeBytes,
  });

  return NextResponse.json({
    url: stored.publicUrl,
    kind: mediaKindOf(found.name, contentType) === "audio" ? "audio" : "video",
    fileName: found.name,
    sizeBytes: stored.sizeBytes,
    modifiedAt: found.modifiedAt.toISOString(),
  });
}
