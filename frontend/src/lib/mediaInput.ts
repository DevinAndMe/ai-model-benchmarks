// Turning uploaded clip URLs into request-ready model input.
//
// The Arena uploads a clip to S3 and hands the run routes a public https URL.
// What happens next differs by modality, and the difference is not ours to
// choose — it's what OpenRouter accepts:
//
//   image  →  image_url  { url }          URL or data URL
//   video  →  video_url  { url }          URL or data URL  (provider fetches it)
//   audio  →  input_audio { data, format} base64 ONLY — no URL form exists
//
// So video costs us nothing (pass the URL straight through) while audio has to
// be fetched back off S3 and base64-encoded here, on the server, before the
// request can be built. That asymmetry is the whole reason this file exists.

import type { InlineAudio } from "@/lib/openrouter";

// Formats OpenRouter names for `input_audio.format`. Provider support is a
// subset of this (Gemini takes most; GPT-4o-audio wants wav/mp3) — an
// unsupported one comes back as an upstream 4xx, which the Arena surfaces.
const AUDIO_FORMAT_BY_EXT: Record<string, string> = {
  wav: "wav",
  mp3: "mp3",
  mpeg: "mp3",
  mpga: "mp3",
  aiff: "aiff",
  aif: "aiff",
  aac: "aac",
  ogg: "ogg",
  oga: "ogg",
  opus: "ogg",
  flac: "flac",
  m4a: "m4a",
  weba: "ogg",
};

const AUDIO_FORMAT_BY_MIME: Record<string, string> = {
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/aiff": "aiff",
  "audio/x-aiff": "aiff",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/opus": "ogg",
  "audio/flac": "flac",
  "audio/x-flac": "flac",
  "audio/mp4": "m4a",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/webm": "ogg",
};

const VIDEO_EXTS = new Set(["mp4", "mpeg", "mpg", "mov", "webm", "m4v", "avi", "mkv"]);
const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"]);

// Base64 inflates by 4/3 and the encoded audio rides inside the JSON request
// body, so an oversized file is a slow request that ends in a provider reject.
// 20 MB of source audio (~27 MB encoded) is far more than the short clips this
// is built for, and small enough to fail fast and clearly when it isn't.
export const MAX_INLINE_AUDIO_BYTES = 20 * 1024 * 1024;

export type MediaKind = "image" | "video" | "audio" | "other";

function extensionOf(url: string): string {
  // Strip query/hash before reading the extension — S3 URLs can carry either.
  const path = url.split(/[?#]/)[0];
  const dot = path.lastIndexOf(".");
  if (dot === -1) return "";
  return path.slice(dot + 1).toLowerCase();
}

// Best-effort modality of an uploaded file, from its mime type when we have one
// (the picker records it) and its extension otherwise. Used to file a clip as
// the right artifact type and to route it to the right content part.
export function mediaKindOf(url: string, mimeType?: string | null): MediaKind {
  const mime = (mimeType ?? "").split(";")[0].trim().toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";

  const ext = extensionOf(url);
  if (IMAGE_EXTS.has(ext)) return "image";
  if (VIDEO_EXTS.has(ext)) return "video";
  if (ext in AUDIO_FORMAT_BY_EXT) return "audio";
  return "other";
}

// Map a URL + optional content-type to OpenRouter's audio format tag. Falls
// back to mp3, the most widely accepted of the lot, rather than failing — a
// wrong guess is a clear upstream error, while refusing to send is a dead end.
export function audioFormatFor(url: string, contentType?: string | null): string {
  const mime = (contentType ?? "").split(";")[0].trim().toLowerCase();
  if (mime && AUDIO_FORMAT_BY_MIME[mime]) return AUDIO_FORMAT_BY_MIME[mime];
  const ext = extensionOf(url);
  return AUDIO_FORMAT_BY_EXT[ext] ?? "mp3";
}

// Fetch an audio file (an S3 URL we just uploaded, or any public https URL) and
// return it as the base64 payload OpenRouter wants. Throws with a message meant
// to be read in an Arena column — these surface as the run's error text.
export async function inlineAudioFromUrl(url: string): Promise<InlineAudio> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch (err) {
    throw new Error(
      `Could not fetch the audio clip (${url}): ${err instanceof Error ? err.message : "network error"}`
    );
  }
  if (!res.ok) {
    throw new Error(`Could not fetch the audio clip (${url}): HTTP ${res.status}`);
  }

  // Check the declared length before downloading when the server offers one, so
  // an oversized file doesn't have to be pulled down just to be rejected.
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_INLINE_AUDIO_BYTES) {
    throw new Error(
      `Audio clip is ${(declared / 1024 / 1024).toFixed(1)} MB — the limit is ${
        MAX_INLINE_AUDIO_BYTES / 1024 / 1024
      } MB because audio has to be inlined as base64. Trim it or compress it.`
    );
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_INLINE_AUDIO_BYTES) {
    throw new Error(
      `Audio clip is ${(buffer.length / 1024 / 1024).toFixed(1)} MB — the limit is ${
        MAX_INLINE_AUDIO_BYTES / 1024 / 1024
      } MB because audio has to be inlined as base64. Trim it or compress it.`
    );
  }

  return {
    data: buffer.toString("base64"),
    format: audioFormatFor(url, res.headers.get("content-type")),
  };
}

// Resolve every audio URL on a run into inline base64, in parallel. Empty in,
// empty out — the common (no audio) case costs nothing.
export async function inlineAudioFromUrls(urls: string[]): Promise<InlineAudio[]> {
  if (urls.length === 0) return [];
  return Promise.all(urls.map(inlineAudioFromUrl));
}
