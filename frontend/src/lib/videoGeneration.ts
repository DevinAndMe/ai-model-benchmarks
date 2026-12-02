// Video generation: the settings a clip is made with, and what it costs.
//
// Pure functions over OpenRouter's `GET /api/v1/videos/models` rows, so the
// Arena (client), batch-run and the server-side run all agree on what a model
// is asked for and what that is expected to cost. The fetch itself lives in
// lib/videoModels.ts (server only).
//
// Background and measurements: docs/design/20261006_VIDEO_GENERATION_RESEARCH.md.

/** One row of GET /api/v1/videos/models, narrowed to what this app reads. */
export type VideoModelSpec = {
  id: string;
  /** Null for models that edit or upscale an existing video (no free-standing clip). */
  durations: number[] | null;
  resolutions: string[] | null;
  aspectRatios: string[] | null;
  frameImages: string[] | null;
  /** null: the model has no audio switch (Grok returns an audio track regardless). */
  generateAudio: boolean | null;
  /** Mixed units by key name: `cents_*` in cents, `duration_seconds*` in dollars, `video_tokens*` in $/token. */
  pricingSkus: Record<string, string>;
};

export type VideoSettings = {
  duration: number;
  resolution: string;
  aspectRatio: string;
  generateAudio: boolean;
};

// Every video challenge is made at these settings, so a round compares like
// with like. 3 seconds is the line drawn on 2026-10-06: it keeps the clips short
// and cheap, and it is a length eleven models can make — Seedance (4 s minimum),
// Veo (4/6/8 s only), Hailuo and FLUX.3 Video (5 s minimum) cannot, and are left
// out rather than given a different length. 720p is a resolution all eleven
// offer. Audio is off: it is extra cost on Kling, and Grok adds a track anyway.
export const VIDEO_DEFAULTS: VideoSettings = {
  duration: 3,
  resolution: "720p",
  aspectRatio: "16:9",
  generateAudio: false,
};

// Models that can make a 3-second clip, newest family first. Left out: HappyHorse
// 1.0 for 1.1, Gemini Omni 1.1 for 1.2, and TBC Mischief 1, described as image to
// video. Used as the Arena preset for video challenges and as the reference lineup
// for plans.
export const VIDEO_LINEUP = [
  "google/gemini-omni-1.2-flash",
  "x-ai/grok-imagine-video-1.5-lite",
  "x-ai/grok-imagine-video-1.5",
  "x-ai/grok-imagine-video",
  "alibaba/wan-3.0",
  "alibaba/wan-3.0-prime",
  "alibaba/wan-2.7",
  "alibaba/happyhorse-1.1",
  "kwaivgi/kling-v3.0-pro",
  "kwaivgi/kling-v3.0-std",
  "runway/gen-4.5",
];

/** The raw API row → VideoModelSpec. */
export function parseVideoModelRow(row: Record<string, unknown>): VideoModelSpec | null {
  if (typeof row.id !== "string") return null;
  const list = <T,>(v: unknown, pick: (x: unknown) => x is T): T[] | null =>
    Array.isArray(v) ? v.filter(pick) : null;
  const isNum = (x: unknown): x is number => typeof x === "number";
  const isStr = (x: unknown): x is string => typeof x === "string";
  const skus: Record<string, string> = {};
  if (row.pricing_skus && typeof row.pricing_skus === "object") {
    for (const [k, v] of Object.entries(row.pricing_skus as Record<string, unknown>)) {
      if (typeof v === "string" || typeof v === "number") skus[k] = String(v);
    }
  }
  return {
    id: row.id,
    durations: list(row.supported_durations, isNum),
    resolutions: list(row.supported_resolutions, isStr),
    aspectRatios: list(row.supported_aspect_ratios, isStr),
    frameImages: list(row.supported_frame_images, isStr),
    generateAudio: typeof row.generate_audio === "boolean" ? row.generate_audio : null,
    pricingSkus: skus,
  };
}

/** Height in pixels of a resolution label, for ordering ("480p" → 480, "2K" → 1440). */
function resolutionRank(res: string): number {
  const p = /^(\d+)p$/i.exec(res);
  if (p) return Number(p[1]);
  const k = /^(\d(?:\.\d)?)K$/i.exec(res);
  if (k) return Number(k[1]) === 1 ? 1080 : Number(k[1]) * 720;
  return 0;
}

/**
 * What one model will actually be asked for, or why it cannot take part.
 *
 * Duration is strict: a model that cannot make exactly `wanted.duration`
 * seconds is out, not given the nearest length — a 4-second clip next to nine
 * 3-second ones is not the same test. Resolution falls back to the lowest the
 * model offers above the wanted one (then the highest below), and the run
 * records what was sent. Aspect ratio is left off for a model that does not list
 * it. `generate_audio` is only sent to a model that has the switch.
 */
export function resolveVideoSettings(
  spec: VideoModelSpec | null | undefined,
  wanted: VideoSettings = VIDEO_DEFAULTS
):
  | { ok: true; settings: VideoSettings; request: Record<string, unknown> }
  | { ok: false; reason: string } {
  if (!spec) {
    return {
      ok: false,
      reason: "Not in OpenRouter's video model list (GET /api/v1/videos/models) — cannot generate a clip.",
    };
  }
  if (!spec.durations || spec.durations.length === 0) {
    return { ok: false, reason: "This model edits or upscales an existing video; it does not make a clip from a prompt." };
  }
  if (!spec.durations.includes(wanted.duration)) {
    return {
      ok: false,
      reason: `Cannot make a ${wanted.duration}-second clip (supports ${summarizeDurations(spec.durations)}).`,
    };
  }

  let resolution = wanted.resolution;
  if (spec.resolutions && spec.resolutions.length && !spec.resolutions.includes(resolution)) {
    const want = resolutionRank(resolution);
    const sorted = [...spec.resolutions].sort((a, b) => resolutionRank(a) - resolutionRank(b));
    resolution = sorted.find((r) => resolutionRank(r) >= want) ?? sorted[sorted.length - 1];
  }

  const request: Record<string, unknown> = { duration: wanted.duration, resolution };
  const aspectOk = !spec.aspectRatios || spec.aspectRatios.includes(wanted.aspectRatio);
  if (aspectOk) request.aspect_ratio = wanted.aspectRatio;
  if (spec.generateAudio !== null) request.generate_audio = wanted.generateAudio;

  return {
    ok: true,
    settings: {
      duration: wanted.duration,
      resolution,
      aspectRatio: aspectOk ? wanted.aspectRatio : "model default",
      // A model with no switch decides for itself; Grok always adds a track.
      generateAudio: spec.generateAudio === null ? true : wanted.generateAudio,
    },
    request,
  };
}

function summarizeDurations(d: number[]): string {
  const s = [...d].sort((a, b) => a - b);
  const contiguous = s.every((v, i) => i === 0 || v === s[i - 1] + 1);
  return contiguous && s.length > 2 ? `${s[0]}–${s[s.length - 1]} s` : `${s.join(", ")} s`;
}

const MIN_BILLED_SECONDS = 5;
/** Model id prefixes measured billing the clip's actual length. */
const EXACT_SECOND_BILLING = ["x-ai/grok-imagine-video"];

const DIMS: Record<string, [number, number]> = {
  "480p": [864, 480],
  "720p": [1280, 720],
  "768p": [1366, 768],
  "1080p": [1920, 1080],
};

/**
 * List-price cost of one clip from the model's `pricing_skus`, or null when no
 * SKU fits. `basis: "estimated"` marks the Seedance-style per-"video token"
 * price, converted with width × height × 24 fps × seconds / 1024 — a formula
 * that has not been checked against a bill.
 *
 * Measured 2026-10-06: Grok billed exactly this ($0.06 for 3 s at 480p, plus
 * $0.01 per input image). Wan 2.7 billed $0.50 for a 2-second clip listed at
 * $0.10/s, so callers take the larger of this and what the model has actually
 * been billed before (see MediaRunHistory).
 */
export function videoCostUsd(
  spec: VideoModelSpec | null | undefined,
  settings: VideoSettings,
  opts: { inputImages?: number } = {}
): { usd: number | null; basis: "list" | "estimated" } {
  if (!spec) return { usd: null, basis: "list" };
  const sku = spec.pricingSkus;
  const n = (k: string): number | null => {
    const v = sku[k];
    if (v == null) return null;
    const x = parseFloat(v);
    return Number.isFinite(x) ? x : null;
  };
  const r = settings.resolution.toLowerCase();
  const audio = settings.generateAudio && spec.generateAudio !== null;
  const mode = opts.inputImages ? "image_to_video" : "text_to_video";

  const first = (...vals: Array<number | null>) => vals.find((v) => v != null) ?? null;
  const cents = first(n(`cents_per_video_output_second_${r}`), n(`cents_per_second_output_${r}`), n("cents_per_second_output"));
  let perSecond: number | null = cents != null ? cents / 100 : null;
  let basis: "list" | "estimated" = "list";
  if (perSecond == null) {
    perSecond = first(
      audio ? first(n(`duration_seconds_with_audio_${r}`), n("duration_seconds_with_audio")) : null,
      audio ? null : first(n(`duration_seconds_without_audio_${r}`), n("duration_seconds_without_audio")),
      n(`${mode}_duration_seconds_${r}`),
      n(`duration_seconds_${r}`),
      n("duration_seconds"),
      // Gemini Omni lists only `with_audio` SKUs but has an audio switch. With
      // audio off that is still the only price it states, so a spend gate counts
      // it instead of reading the clip as free.
      n(`duration_seconds_with_audio_${r}`),
      n("duration_seconds_with_audio")
    );
  }
  if (perSecond == null) {
    const perToken = first(audio ? n("video_tokens") : first(n("video_tokens_without_audio"), n("video_tokens")));
    const dims = DIMS[r];
    if (perToken != null && dims) {
      const [w, h] = settings.aspectRatio === "9:16" ? [dims[1], dims[0]] : dims;
      perSecond = (perToken * w * h * 24) / 1024;
      basis = "estimated";
    }
  }
  if (perSecond == null) return { usd: null, basis };

  const perImage = first(
    n("cents_per_image_input") != null ? n("cents_per_image_input")! / 100 : null,
    n("reference_images")
  );
  // Kling 3.0 Std billed $0.42 for a 3.04 s clip (5 × $0.084) and Wan 2.7 $0.50
  // for 2 s (5 × $0.10) on 2026-10-06: a 5-second minimum charge the SKUs do not
  // state. Grok billed exact seconds. Models not yet measured are assumed to
  // carry the minimum — this is a worst-case figure.
  const billedSeconds = EXACT_SECOND_BILLING.some((p) => spec.id.startsWith(p))
    ? settings.duration
    : Math.max(settings.duration, MIN_BILLED_SECONDS);
  let usd = perSecond * billedSeconds + (perImage ?? 0) * (opts.inputImages ?? 0);
  const minimum = n("minimum_cents_per_generation");
  if (minimum != null) usd = Math.max(usd, minimum / 100);
  return { usd, basis };
}
