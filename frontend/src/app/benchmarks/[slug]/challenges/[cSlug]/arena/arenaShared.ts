// Shared types, constants and pure helpers for the Arena.
// See ARENA_FEATURE_DOCUMENTATION.md (this folder) before changing anything.

import { normalizeChallengeType } from "@/lib/types";
import type { AudioVerdict } from "@/lib/models";
import { VIDEO_LINEUP, type VideoModelSpec } from "@/lib/videoGeneration";

// Fallback preset lineup (see 20260619_CAR_ID_VISION_MODELS.md): three Western
// frontier labs + two Chinese challengers. Only used until a preset has been
// saved from the Arena UI ("Save" next to "Preset lineup"), which persists to
// data/arena-preset.json via /api/admin/arena-preset — that file wins once it
// exists. The preset just selects these ids; if one isn't in the synced catalog
// it's still selectable and runnable.
//
// These are all text-output models, so this is the *text* bucket's lineup — see
// PRESET_BUCKETS below. Vision has its own superset (VISION_LINEUP); it used to
// share this constant, and the comment used to say so.
//
// Every id here must be the current generation of its family. A round opened on
// a preselected lineup is a round that gets recorded, and a model one generation
// behind is money spent producing a video that is out of date the day it posts.
// `pnpm check-presets` (and the tail of `pnpm db:sync-models`) reports when one
// of these falls behind the catalog — keep it at zero findings. "Current
// generation of its family" is the test, not "newest thing the vendor listed":
// claude-fable-5.1 stays off this list because Fable is a separate, 2x dearer
// line rather than an Opus successor, and it returns content_filter on
// security-adjacent wording (3 of 4 runs as of 2026-09-03 — "sandboxed frame"
// and "localStorage" were enough), which preselected means an empty column in a
// filmed round.
//
// 2026-10-05: gpt-6-sol → gpt-6.1-sol (same price) and claude-opus-5 →
// claude-opus-5.5 ($4/$20 per M against $5/$25), here and in VISION_LINEUP.
//
// 2026-10-16: gemini-3.8-flash → gemini-4-argon, here, in VISION_LINEUP and
// CLIP_LINEUP. Argon is Google's flagship rather than a Flash, at $2/$10 per M
// against $0.825/$4.125. The Flash line was the pick because from 3.5 on it was
// Google's newest generation (3.1 Pro was the alternative in June and a
// generation older); Gemini 4 ends that, and a Gemini 3.8 column next to a
// listed Gemini 4 is the outdated look this rule exists to prevent. Argon is
// still under Opus 5.5's $4/$20, the other flagship in the row.
//
// 2026-10-29: minimax-m3 → minimax-m3.1-flash, here and in VISION_LINEUP.
// MiniMax describes M3.1 Flash as an improvement on M3 and has listed no
// non-Flash M3.1; it is half M3's price ($0.15/$0.60 against $0.30/$1.20). The
// row stays three Western labs and two Chinese. Its first round here is its
// first run in this project.
export const PRESET_LINEUP = [
  "openai/gpt-6.1-sol",
  "anthropic/claude-opus-5.5",
  "google/gemini-4-argon",
  "qwen/qwen3.8-max-0902",
  "minimax/minimax-m3.1-flash",
];

// Presets are per *bucket*, not global. A challenge only ever fans out to models
// that can produce its output, so one shared lineup can't serve every type — an
// image challenge preselecting the text lineup above would open the Arena with
// five models that physically cannot answer it (and would be filtered out of the
// picker list below the chips, so they couldn't even be unticked normally).
//
// The buckets deliberately mirror arenaCatalogQuery's cases: same challenge type
// in, same partition out, so what the preset selects is always a subset of what
// the picker offers.
export type PresetBucket = "text" | "vision" | "clip" | "image" | "audio" | "video";

export function presetBucketFor(challengeType: string): PresetBucket {
  // Retired stored values ("vision", "vision-video") normalise to their current
  // type, so a stale row still buckets sanely.
  switch (normalizeChallengeType(challengeType)) {
    case "vision-image":
    case "vision-frame":
      return "vision";
    case "vision-clip":
      return "clip";
    case "image":
      return "image";
    case "tts":
      return "audio";
    case "video":
      return "video";
    default:
      return "text";
  }
}

// The vision lineup — image in, text out — and why it is no longer PRESET_LINEUP.
//
// Image input is the *widest* catalog in the app, the opposite problem to clips
// below: nearly everything that emits text now takes a picture, so for a long
// time "the text lineup" and "the vision lineup" had the same right answer and
// vision rode along on PRESET_LINEUP. They have stopped having the same answer.
// The five in PRESET_LINEUP are chosen as *text* frontier models; the models
// worth a vision column include ones that are only interesting here, and every
// one of them had to be ticked by hand on every round. That is precisely the
// failure a preselected lineup exists to prevent, one bucket over.
//
// So: the five text names, kept, plus three that the car-identification rounds
// were already reaching for manually.
//   • x-ai/grok and bytedance-seed/seed-2-1-turbo — two of the five columns
//     in the 2026-08-14 car-ID round, hand-ticked every time until now. Grok
//     moved 4.6 → 4.7 on 2026-09-23 ($2 → $1.60/M in).
//   • DeepSeek's vision column. It started as deepseek-v4-flash-vision-exp
//     (listed 2026-08-21, DeepSeek's first image-input model), and moved on
//     2026-09-23 to deepseek-v4.1-flash, the first general DeepSeek release to
//     take images — the experiment folded into the main line, at $0.10/M in
//     against the exp model's $0.22. On 2026-10-29 it moved to
//     deepseek-v4.1-flash-1017, the October 17 snapshot DeepSeek now serves
//     as `deepseek-flash`, at $0.15/M in ($0.30 in weekday peak hours)
//     against the base listing's $0.045.
//
// Eight columns is a wider round than five, and deliberately so — a still is the
// cheapest input in the app (IMAGE_TOKENS_ESTIMATE, once, per column), so the
// vision bucket can afford a bench the text one cannot.
//
// Price spans $0.15/M to $4/M in, ~27×, with deepseek-v4.1-flash-1017 and
// minimax-m3.1-flash sharing the floor (catalog prices on 2026-10-29; it was
// $0.045 to $4, ~90×, before both moved to their successors). Not designed the
// way CLIP_LINEUP's axes are, but worth not collapsing: an answer that costs a
// fifth of Opus's and is nearly as good is a result, and you can only see it if
// both are in the row.
//
// Same rule as PRESET_LINEUP: every id is the current generation of its family,
// and `pnpm check-presets` reports when one falls behind the catalog.
export const VISION_LINEUP = [
  "openai/gpt-6.1-sol",
  "anthropic/claude-opus-5.5",
  "google/gemini-4-argon",
  "qwen/qwen3.8-max-0902",
  "minimax/minimax-m3.1-flash",
  "x-ai/grok-4.7",
  "bytedance-seed/seed-2-1-turbo",
  "deepseek/deepseek-v4.1-flash-1017",
];

// The clip lineup, and why it isn't PRESET_LINEUP.
//
// Video input is the narrowest catalog in the app: of ~390 live models, 46 take
// video and emit text, and *none* of them are OpenAI, Anthropic, xAI, Mistral or
// DeepSeek — outside Google, no Western frontier lab accepts video on OpenRouter
// at all. So three of the five names in PRESET_LINEUP physically cannot answer a
// clip challenge, and the habit of reaching for that lineup is exactly why the
// first clip runs were Gemini and Qwen and nothing else: they are the two
// vendors you already know are in the list.
//
// Hence a hand-picked six, verified against the synced catalog, chosen to spread
// the two axes that actually separate video models:
//   • hears / doesn't — qwen3.7-flash and glm-5.3-flash are probed `deaf` and
//     should say so (see the "No audio reached me" clause the clip challenges
//     carry); glm-5.3-flash is the sharper of the two, probed deaf and fluent
//     about it — read its curatorNote before writing it off. mimo is probed
//     `hears`. gemini-4-argon, muse-spark-open and seed-2-1-turbo replaced
//     probed entries in their families and are not probed themselves yet: `pnpm
//     probe-audio` settles them, and until it does the hearing side of this axis
//     rests on mimo alone. muse-spark-open lists audio as an input modality,
//     which muse-spark-1.3 did not; that is a catalog field, not a verdict.
//     Do not assume a family's verdict carries across a generation — that
//     assumption is the reason the probe exists, and the
//     2026-09-03 refresh spent muse-spark 1.2's `hears` to keep the lineup on
//     this generation.
//   • price — $0.018/M to $2/M input, ~110× across one row of columns, and the
//     six sit at $0.018 / $0.03 / $0.14 / $0.50 / $1.25 / $2.00 rather than
//     bunching at either end (catalog prices on 2026-10-16; glm-5.3-flash has
//     dropped from $0.075 since it was picked).
// Two Western (Google, Meta) against four Chinese labs, which is the same
// framing PRESET_LINEUP uses; there is no wider Western bench to pick from.
//
// Re-check after a `pnpm db:sync-models` that moves the video catalog — which
// now tells you, rather than waiting to be asked. Keeping this current is a
// narrower job than the text lineup: "newest" here must not cost the spread.
// qwen3.7-flash is $0.03/M and there is no 3.8 at that price, so upgrading it
// would collapse the price axis to nothing; it is pinned below instead.
//
// The 2026-09-03 refresh moved three of the six on and cost the spread nothing:
// gemini 3.7→3.8 and muse-spark 1.2→1.3 are both same-price successors, and
// glm-5v-turbo → glm-5.3-flash is 16× cheaper than the model it replaces, which
// pulled a column off the $1.20/$1.25 huddle at the top and filled the empty
// rung above qwen. What it did cost is a probe verdict — see the axis above.
//
// 2026-10-16: gemini-3.8-flash → gemini-4-argon (see PRESET_LINEUP; it raises
// the top rung from $1.25 to $2.00) and muse-spark-1.3 → muse-spark-open, the
// newer Spark at the identical $1.25/$4.25, which keeps Meta's rung where it
// was. muse-wonder was the other candidate; at $4/$20 it would have stacked a
// second flagship-priced column above Argon at the top of the price axis.
// Spark Open is billed as coding-optimized, so its first clip round is also
// the first evidence of how it reads video.
export const CLIP_LINEUP = [
  "google/gemini-4-argon",
  "meta/muse-spark-open",
  "qwen/qwen3.7-flash",
  "z-ai/glm-5.3-flash",
  "bytedance-seed/seed-2-1-turbo",
  "xiaomi/mimo-v2.5",
];

// Preselected models kept on purpose, and why. `pnpm check-presets` reports
// these as `pinned` rather than stale, so the report stays a list of decisions
// still to make — a check that repeats a decision you already took is a check
// you learn to skip.
//
// A pin never silences `retired` or `unknown`: no reason written months ago can
// make a delisted model runnable.
//
// `asOf` is the day the decision was made, and a pin only silences successors
// listed on or before it. A model listed later is a question the pin never
// answered. Until 2026-10-05 pins had no date, and the claude-opus-5 pin —
// written on 2026-09-03 to keep claude-fable-5.1 out — went on silencing
// claude-opus-5.5, the actual Opus successor, for two weeks after it was
// listed. Both lineups and three benchmark judges stayed one generation behind
// with the report saying `pinned`.
export type PresetPin = { reason: string; asOf: string };

export const PRESET_PINS: Record<string, PresetPin> = {
  // mimo-v2.6-flash is the same-price successor ($0.14/M, same four input
  // modalities) and the swap is one line once it is probed. Until then, moving
  // would leave the clip lineup's hears/deaf axis with no probed hearer at all.
  "xiaomi/mimo-v2.5": {
    reason:
      "the clip lineup's only probed `hears` model — mimo-v2.6-flash is the " +
      "same-price successor but unprobed; swap once `pnpm probe-audio` says it hears",
    asOf: "2026-09-23",
  },
  "qwen/qwen3.7-flash": {
    reason:
      "the $0.03/M floor of the clip lineup's price axis — every 3.8 is 15x dearer, " +
      "so upgrading it would leave the lineup spanning 4x instead of ~40x",
    asOf: "2026-09-23",
  },
  // VIDEO_LINEUP is every model that can make a 3-second clip, not one per
  // family (see lib/videoGeneration.ts), so an older version beside its
  // successor is the design. These four were in it from the start.
  "alibaba/wan-2.7": {
    reason:
      "one of two video models measured to accept reference images (2026-10-06 probe); " +
      "wan-3.0 is already in the lineup beside it and its reference support is untested",
    asOf: "2026-10-16",
  },
  "x-ai/grok-imagine-video": {
    reason:
      "the other measured reference-image model, and the one that held the face in the " +
      "probe; grok-imagine-video-1.5-lite returns 400 on references. 1.5 and 1.5 Lite are in the lineup too",
    asOf: "2026-10-16",
  },
  "x-ai/grok-imagine-video-1.5": {
    reason:
      "1.5 Lite is the cheaper sibling of the same release, not a successor; " +
      "the video lineup carries both",
    asOf: "2026-10-16",
  },
  "alibaba/happyhorse-1.1": {
    reason:
      "current version of its own family (it superseded 1.0, which is out); Wan 3.0 / 3.0 Prime " +
      "are a different Alibaba family and already in the lineup",
    asOf: "2026-10-16",
  },
};

// Built-in fallback per bucket. Image and audio start *empty* on purpose: there
// is no obvious default lineup for them, and an empty selection is honest
// ("pick some") where a wrong one is a trap you only notice when every column
// 404s. Clip used to be empty for that reason too, but the trap it was avoiding
// is a lineup that *can't take the input* — and CLIP_LINEUP is checked against
// the catalog for exactly that, so the honest default is now a real lineup.
// Clip still has its own bucket rather than sharing "vision" precisely because
// the vision lineup is image-input models — most of them cannot take a video at
// all, so inheriting it would preselect models that must fail.
// Select a lineup once and hit Save — it persists per bucket from then on.
export const PRESET_BUCKETS: Record<PresetBucket, string[]> = {
  text: PRESET_LINEUP,
  vision: VISION_LINEUP,
  clip: CLIP_LINEUP,
  image: [],
  audio: [],
  // The models that can make a 3-second clip (VIDEO_DEFAULTS), newest version
  // of each family. See lib/videoGeneration.ts for who is out and why.
  video: VIDEO_LINEUP,
};

export function defaultPresetFor(challengeType: string): string[] {
  return PRESET_BUCKETS[presetBucketFor(challengeType)];
}

// How this challenge's model input is assembled — drives which input UI the
// arena shows and whether a run may proceed without one.
//   "video": grab a frame from a local video (car identification etc.)
//   "image": upload a single still image
//   "clip":  send a whole short video/audio file, not a still
//   "none":  prompt-only (reasoning, code, generation, …) — no input UI at all
// Note "vision-frame" → "video": the *input* the user works with is a video,
// even though what leaves the browser is one still.
export type ArenaInputMode = "video" | "image" | "clip" | "none";

export function arenaInputMode(challengeType: string): ArenaInputMode {
  switch (normalizeChallengeType(challengeType)) {
    case "vision-frame":
      return "video";
    case "vision-image":
    // An image-generation challenge may hand the model a reference picture to
    // draw FROM — the same still-upload UI as a vision challenge, pointed at the
    // other end of the pipe. See inputIsOptional for why it is not the same mode.
    case "image":
    // A video challenge may hand the model a still to start the clip from (its
    // first frame) — the same optional upload as image generation.
    case "video":
      return "image";
    case "vision-clip":
      return "clip";
    default:
      return "none";
  }
}

// Whether this challenge's input may be left off — the one thing image
// generation does not share with the vision types above.
//
// A vision challenge without its picture is not the challenge: the prompt asks
// what is in a frame there is no frame for, so both the Arena and the batch
// runner refuse to start one. An image-generation challenge is the opposite
// shape. Every one written before this existed is prompt-only ("draw a hedge
// fund CFO") and stays that way; a reference picture is an *extra* the prompt
// may or may not lean on. So "image" gets the upload UI and none of the
// refusals, and the two facts are separate functions because they are separate
// questions — which UI, and may we run without it.
//
// Note this is about the app, not the model: OpenRouter's images endpoint
// advertises input_references with a MINIMUM of 1 on the Recraft V4 Styles
// family, so those slugs fail upstream without one. That is a per-model
// contract and it surfaces as a normal run error in the column, which is the
// right place for it — it is not something the challenge type can promise.
export function inputIsOptional(challengeType: string): boolean {
  const t = normalizeChallengeType(challengeType);
  return t === "image" || t === "video";
}

// Cap the long edge of grabbed frames. Vision models tile/cap images anyway, so
// this trims upload size, latency, and per-image token cost with no real accuracy
// loss for "what cars are these" tasks.
export const MAX_FRAME_EDGE = 1536;

// Rough per-image token overhead a vision model pays for one ≤1536px frame.
// Providers tile/cap differently; this is deliberately a coarse ballpark.
export const IMAGE_TOKENS_ESTIMATE = 1100;

// ─── Image generation: the worst case for one image ─────────────────────────
//
// The token formula (prompt × prompt price + completion × the output ceiling)
// prices an image model at almost nothing, because image output is billed on a
// separate `image_output` price it never reads. Image-only models (Flux,
// Seedream, …) list "0" for prompt and completion, so they came out free —
// and free is not "unpriced", so nothing flagged them. Measured on the 2026-10-06
// Nano Banana 2.1 plan: "≤ $0.1682" per five-model round, $0.2315 billed.
//
// `image_output` is $/image-token, and how many image tokens one image costs is
// per model and not in the catalog: Gemini bills 1,120 at its default size, the
// images endpoint reports 4,096–16,384 for Flux/Seedream and then bills a flat
// per-image price that matches neither. So the number to trust is what this app
// has actually been billed for that model before (ImageRunHistory). Our request
// shape never changes — model, prompt, n=1, no size — so the history describes
// the next call. Without history it falls back to a deliberately high guess.

/** What one model's completed image-generation runs here have actually cost. */
export type ImageRunHistory = {
  runs: number;
  maxCostUsd: number;
  /** Largest `completion_tokens_details.image_tokens` reported; null if never reported. */
  maxImageTokens: number | null;
};

/** No history, chat-path model (image + text out): Gemini's 4K image is ~2,000 tokens. */
export const ASSUMED_IMAGE_TOKENS_CHAT = 2000;
/** No history, images-endpoint model: Seedream reports 16,384, the most seen. */
export const ASSUMED_IMAGE_TOKENS_IMAGE_ONLY = 16384;

/**
 * Worst-case cost of one image-generation call, or null when nothing about the
 * model is priced. `imageOnly` is the images-endpoint discriminator (outputs
 * image and not text — see usesImagesEndpoint).
 *
 * Image-only: the most it has been billed, else image_output × 16,384.
 * Chat path (image + text): the token ceiling as for any text model — a
 * reasoning image model can spend it all thinking (NB 2.1 at high effort did) —
 * plus image_output × the most image tokens it has reported, and never less than
 * the most it has been billed.
 */
export function imageRunWorstCaseUsd(opts: {
  modelId: string;
  pricing: Record<string, unknown>;
  imageOnly: boolean;
  promptTokens: number;
  maxTokens: number;
  history?: ImageRunHistory | null;
}): { usd: number | null; basis: "recorded" | "assumed" } {
  const { pricing, history } = opts;
  const recorded = history && history.runs > 0 ? history : null;
  const imageOut = parsePrice(pricing.image_output);

  // script/… rows store image_output as dollars per IMAGE (see isScriptModelId).
  if (isScriptModelId(opts.modelId)) {
    if (recorded) return { usd: recorded.maxCostUsd, basis: "recorded" };
    return { usd: imageOut, basis: "assumed" };
  }

  if (opts.imageOnly) {
    if (recorded) return { usd: recorded.maxCostUsd, basis: "recorded" };
    return {
      usd: imageOut != null ? imageOut * ASSUMED_IMAGE_TOKENS_IMAGE_ONLY : null,
      basis: "assumed",
    };
  }

  const prompt = parsePrice(pricing.prompt);
  const completion = parsePrice(pricing.completion);
  if (prompt == null && completion == null && imageOut == null) {
    return { usd: recorded?.maxCostUsd ?? null, basis: recorded ? "recorded" : "assumed" };
  }
  const imageTokens = recorded?.maxImageTokens ?? ASSUMED_IMAGE_TOKENS_CHAT;
  const formula =
    (prompt ?? 0) * opts.promptTokens +
    (completion ?? 0) * opts.maxTokens +
    (imageOut ?? 0) * imageTokens;
  return {
    usd: Math.max(formula, recorded?.maxCostUsd ?? 0),
    basis: recorded?.maxImageTokens != null ? "recorded" : "assumed",
  };
}

// Clip input is billed by *duration*, not by file size, and it is the one thing
// in the arena that can quietly cost real money — a minute of video is worth
// more input tokens than the entire prompt history of a text challenge. These
// are coarse ballparks from Gemini's published rates (~258 tokens per sampled
// frame at 1 fps, ~32 tokens per second of audio); other providers differ, some
// by a lot. Used only for the worst-case estimate under the Run button.
export const VIDEO_TOKENS_PER_SECOND = 300;
export const AUDIO_TOKENS_PER_SECOND = 32;

// What a clip costs when its duration isn't known yet (metadata still loading,
// or a restored session where only the S3 URL came back). Deliberately not zero
// — showing "$0.00" for an unmeasured clip is the one wrong answer here.
export const ASSUMED_CLIP_SECONDS = 15;

// Above this the arena warns before running: providers reject long clips, and
// on video the token cost climbs fast enough to be worth a second look.
export const CLIP_WARN_SECONDS = 90;
// Above this the arena warns on upload size (slow upload, likely provider
// reject). Not a hard limit — audio has one (MAX_INLINE_AUDIO_BYTES, enforced
// server-side); video is passed to the provider as a URL, so nothing local caps it.
export const CLIP_WARN_BYTES = 64 * 1024 * 1024;

export type ClipKind = "video" | "audio";

export function formatClipDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "unknown length";
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}m ${s.toString().padStart(2, "0")}s`;
}

// Relative age of a recording, in the units that matter for "is this the take I
// just made?" — seconds and minutes, where formatModelAge's day buckets are
// useless.
export function formatRecencyShort(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const secs = Math.max(0, (now - t) / 1000);
  if (secs < 60) return `${Math.round(secs)}s ago`;
  if (secs < 3600) return `${Math.round(secs / 60)}m ago`;
  if (secs < 86_400) return `${Math.round(secs / 3600)}h ago`;
  return `${Math.round(secs / 86_400)}d ago`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export type RunStatus = "running" | "done" | "error";

// Run.visibility / Challenge.visibility. Nothing reaches the public site until
// `pnpm db:publish-snapshot`, which copies only public rows — so this is pure
// curation, never a live publish. New runs are created private (schema default);
// challenges are created public.
export type Visibility = "public" | "private";

export type Usage = {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
};

export type RunResult = {
  status: RunStatus;
  text?: string;
  /**
   * The model's thinking, when the provider exposed it. Shown ONLY when there is
   * no answer text — a reasoning model that spent its whole ceiling thinking has
   * something real to show, and labelling that as "(no text returned)" (which is
   * what this column did on the first translate-video-titles round) reports a harness limit
   * as a model failure. Never rendered as the answer, and never scored as one.
   */
  reasoningText?: string;
  /**
   * How much thinking this column has on record, when the text itself was not
   * sent. Restored columns get this instead of `reasoningText` so that every
   * column can OFFER its reasoning without the page carrying all of it — the
   * text is fetched from /api/runs/:id/reasoning when you open the panel.
   *
   * A live column has `reasoningText` already (it came back with the answer)
   * and does not need this. Zero or absent means there is nothing to show.
   */
  reasoningChars?: number;
  /**
   * The model's written refusal, when it declined to answer at all.
   *
   * A refusal is a RESULT and one of the more interesting ones a benchmark can
   * record: the model understood the request and chose not to comply, on a
   * prompt its rivals answered. It arrives as `message.refusal` with
   * `content: null` and `finish_reason: "content_filter"`, and because only
   * `content` was ever read it used to render as an empty column — the app had
   * the explanation in hand and dropped it. See extractRefusal in lib/openrouter.
   *
   * Never merged into `text`: it must not be scored as the answer.
   */
  refusalText?: string;
  /**
   * The output ceiling this run was actually given. Carried so a truncated column
   * can name the number to raise instead of leaving the operator to guess which
   * of the four places that set it was in force.
   */
  maxTokensUsed?: number;
  /**
   * The reasoning effort this run was actually sent (Run.reasoningEffort), or
   * null for "no `reasoning` field went out, so the provider's default applied".
   *
   * Read back from the created run rather than assumed from the control: the
   * effort is dropped for models that don't take the parameter, so the column
   * must report what happened to *it*, not what the operator typed for the
   * lineup. Never guessed from the reasoning-token count — a model thinking hard
   * by default and one told to think hard look identical from here.
   */
  reasoningEffort?: string | null;
  /** Output media (image-gen / TTS challenges): artifact URLs from the turn. */
  images?: string[];
  /** Generated clips (video challenges). */
  videos?: string[];
  audio?: string[];
  /**
   * Complete HTML documents the model returned (code challenges), as inline
   * source — rendered live in a sandboxed frame rather than linked. Extracted
   * server-side by lib/htmlArtifact.ts; see mediaFromTurnArtifacts.
   */
  pages?: string[];
  error?: string;
  /**
   * The failure verbatim: OpenRouter's own line, then every upstream provider
   * message it carried (see formatRunModelError). Shown raw under the friendly
   * headline, because the headline is a guess and this is what happened.
   */
  errorDetail?: string;
  /** Which provider rejected the call, when the error named one. */
  errorProvider?: string | null;
  /**
   * Why this column is still running when nothing in this browser is running it.
   *
   * A run sent to the OpenRouter Batch API is recorded `status: "queued"` and is
   * answered within 24 hours by whatever process next runs `pnpm batch-poll` —
   * so a restored round can legitimately hold a column that is neither finished
   * nor failed nor being worked on here. It maps onto RunStatus "running",
   * which is the truthful mapping (in flight, not done, not lost) and the one
   * every existing `status === "done"` filter already handles correctly.
   *
   * What it must NOT do is render as "thinking…", which claims a model is
   * composing an answer right now. This says what is actually true instead.
   */
  queuedNote?: string;
  durationMs?: number | null;
  costUsd?: number;
  provider?: string | null;
  resolved?: string | null;
  openrouterId?: string | null;
  finishReason?: string | null;
  usage?: Usage;
  runId?: string;
  /**
   * Sampler challenges only: how many independent takes this column's run
   * holds, out of Challenge.maxTurns. The column shows take 1; takes 2..N are
   * fired through /api/runs/:id/resubmit the moment take 1 lands, at the same
   * temperature, budget and effort, and are compared on the Takes page.
   */
  takes?: { have: number; total: number; pending: boolean; error?: string };
  /** Epoch ms when this column started running — drives the live timer. */
  startedAt?: number;
  /** True while tokens are still streaming in (streaming flag). */
  streaming?: boolean;
  // Score persisted on the Run (PATCH /api/runs/:id) — set from the arena's own
  // rating bar, or restored from a past session. `score` is always the numeric
  // finalScore (subjective labels map through SUBJECTIVE_SCALE); `scoreLabel` is
  // only set on subjectively-scored challenges.
  score?: number | null;
  scoreLabel?: string | null;
  scoreNotes?: string | null;
  /**
   * Run.visibility, so a finished column can be marked for the public site from
   * the arena itself (POST /api/publish). Undefined until the run exists; a
   * fresh run comes back private.
   */
  visibility?: Visibility;
};

// A past fan-out reloaded from the DB (arena history → "open in arena"). The
// input comes back as its S3 URL, so re-running the lineup reuses it without
// re-uploading — the restored screen behaves as if it had just been run.
//
// `frameUrl` and `clip` are separate fields, not one polymorphic input, because
// they restore into different UI: a frame paints the image cell (and can be
// enlarged in the lightbox), a clip mounts a <video>/<audio> player. Exactly one
// is ever set for a given session — whichever the challenge type sent.
export type RestoredSession = {
  id: string;
  createdAt: string; // ISO timestamp of the original fan-out
  frameUrl: string | null;
  clip: { url: string; kind: ClipKind } | null;
  /**
   * The ChallengeVersion this round actually answered.
   *
   * Carried so that anything added to the round later — a retry, or a model
   * picked after the fact (§8s) — answers the same prompt the round did. A
   * session restored weeks later can easily predate a prompt edit, and a column
   * quietly running v2.1 alongside eight columns of v2.0 is not a comparison at
   * all. Null on rows that never recorded one.
   */
  challengeVersionId: string | null;
  /**
   * Which columns the restore was paged to (page.tsx). A round keeps gaining
   * columns for months; by default only the models with the most recent runs
   * come back, and a banner offers to page back.
   */
  window: {
    /** Columns shown, newest first; null = every column in the round. */
    limit: number | null;
    /** Columns each page back adds. */
    pageSize: number;
    /** Models in the round left out because newer ones filled the page. */
    hiddenModels: number;
    totalModels: number;
    /** ISO date of the newest hidden column's run. */
    newestHidden: string | null;
    /** 1-based page (newest first); null when showing all, a pick, or a legacy ?show=N. */
    page: number | null;
    pages: number;
    /** Set by ?models=: exactly these columns, newest first. */
    picked: string[] | null;
    /** Set by ?focus=: the column to scroll to on load. */
    focus: string | null;
    /** Every model in the round, newest first, with its page. */
    models: { model: string; page: number }[];
    /** Low-priority models left out of this round (lib/lowPriorityModels.ts). */
    lowPriorityHidden: string[];
    /** ?lowpri=1: low-priority models are not being hidden. */
    showLowPriority: boolean;
  };
  results: Array<[string, RunResult]>;
};

// One catalog row as the arena keeps it: enough for the picker list, the cost
// estimate, and the model info panel in the large result view. (This type used
// to be declared here *and* in ArenaView; the copies drifted, which is the same
// trap RunResult fell into. Single source — ArenaView imports it.)
export type PickedModel = {
  id: string;
  name: string;
  group: string | null;
  // $-per-token (OpenRouter pricing strings, parsed). Null when unknown.
  promptPrice: number | null;
  completionPrice: number | null;
  /** Image out and not text: served by the images endpoint. Prices an image round. */
  imageOnly: boolean;
  /** What this model's image runs have been billed here. Sent on image catalogs only. */
  imageRunHistory: ImageRunHistory | null;
  /** OpenRouter's video model row (durations, pricing SKUs). Sent on video catalogs only. */
  videoSpec: VideoModelSpec | null;
  // OpenRouter listing date (ISO) — drives the stale-sink / "> N days" filter
  // and the "listed" fact in the info panel.
  openrouterCreatedAt: string;
  // Read only by the info panel (the "who is this model again?" card you can
  // pull up mid-stream), so these are allowed to be empty/null.
  description: string;
  contextLength: number | null;
  knowledgeCutoff: string | null;
  /** Raw OpenRouter pricing map — see priceFacts() for the unit caveats. */
  pricing: Record<string, unknown>;
  /** Needed by audioClaim() to phrase the untested case correctly. */
  inputModalities: string[];
  /**
   * OpenRouter's `supported_parameters`. Read for one question so far — does this
   * model take a reasoning effort (see supportsReasoning) — which the Run panel
   * uses to say how much of the lineup a chosen effort will actually reach.
   */
  supportedParameters: string[];
  // Curator layer — ours, not OpenRouter's. The info panel is the on-camera
  // explainer, and OpenRouter's blurb is truncated mid-sentence for most models,
  // so this is usually the only substantive thing there is to say.
  curatorSummary: string | null;
  curatorNote: string | null;
  audioInVideo: AudioVerdict;
  audioStandalone: AudioVerdict;
  audioProbedAt: string | null;
};

// `script/…` ids run a local CLI instead of OpenRouter (see lib/scriptModels).
// Matters for pricing display: their catalog row stores `image_output` as
// dollars *per image* (a hand-entered estimate), whereas OpenRouter's own image
// models store it as dollars *per image token*. Same key, different unit.
export function isScriptModelId(id: string): boolean {
  return id.startsWith("script/");
}

// Human-readable age from a day count (modelAgeDays). Kept coarse on purpose —
// on camera "about 3 months ago" is the useful fact, not "94 days".
export function formatModelAge(days: number): string {
  if (days < 1) return "today";
  if (days < 2) return "yesterday";
  if (days < 45) return `${Math.round(days)} days ago`;
  if (days < 365) return `${Math.round(days / 30)} months ago`;
  const years = days / 365;
  return years < 2 ? `${years.toFixed(1)} years ago` : `${Math.round(years)} years ago`;
}

// OpenRouter pricing values are string dollar-amounts-per-token (e.g. "0.0000025").
export function parsePrice(raw: unknown): number | null {
  const n = typeof raw === "string" ? parseFloat(raw) : typeof raw === "number" ? raw : NaN;
  return Number.isFinite(n) ? n : null;
}

// Id for one fan-out batch (Run.arenaSessionId). randomUUID needs a secure
// context (fine on localhost); fall back to a timestamp-random slug elsewhere.
export function newSessionId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

// OpenRouter's 402 comes in two shapes, and they need different fixes. Both
// seen on 2026-10-06 with $0.22 left on the account:
//   "This request requires more credits, or fewer max_tokens. You requested up
//    to 48000 tokens, but can only afford 39348." — the balance itself is short.
//   "This request would exceed your available credits given your current
//    in-flight requests." — each running request reserves its max_tokens worth
//    of credit up front, so a five-model fan-out can be refused on a balance
//    that would cover any one of them; the retry after the others settle
//    went through.
function creditError(status: number | null | undefined, details: string): string | null {
  const text = details ?? "";
  if (/in-flight requests/i.test(text) && /credits/i.test(text)) {
    return "Not enough OpenRouter credits for all the requests running at once (402) — each in-flight request reserves its max_tokens up front. Add credits, or retry once the others finish.";
  }
  const afford = text.match(/requested up to (\d+) tokens, but can only afford (\d+)/i);
  if (afford) {
    return `Not enough OpenRouter credits remaining (402) — the balance covers ${afford[2]} of the ${afford[1]} max_tokens requested. Add credits at openrouter.ai/settings/credits, or lower max tokens.`;
  }
  if (
    status === 402 ||
    /insufficient[_ ](credits|quota|balance)|requires more credits|add more credits/i.test(text)
  ) {
    return "Not enough OpenRouter credits remaining (402) — add credits at openrouter.ai/settings/credits.";
  }
  return null;
}

// Turn an upstream HTTP status into a short, stream-friendly explanation.
export function friendlyError(status: number | null | undefined, details: string): string {
  // `details` is multi-line now: OpenRouter's own line ("400 Provider returned
  // error"), then each upstream provider message it carried. The second line is
  // the one worth putting in a headline — it names the provider and says what
  // actually went wrong. The column prints the whole thing underneath, raw.
  const lines = (details ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const headline = lines.length > 1 ? lines[1] : (lines[0] ?? "");
  const firstLine = headline.length > 220 ? `${headline.slice(0, 220)}…` : headline;

  // Whether thinking can be switched off is a property of the ENDPOINT, and
  // nothing in OpenRouter's `supported_parameters` predicts it: measured
  // 2026-08-14, `reasoning: { effort: "none" }` is served fine by GPT-5.6,
  // Qwen3.7 and Claude Sonnet 5, and rejected outright by Gemini 3.6 Flash and
  // Grok 4.6 with this message. So it can't be filtered out before the call and
  // it cannot be quietly downgraded either — a run recorded as "none" that
  // actually ran at the provider's default would be exactly the silent
  // mislabelling this whole field exists to stop. It fails, and says why.
  if (/reasoning is mandatory/i.test(details)) {
    return 'This model can\'t turn thinking off — it rejects effort "none". Use "minimal" for the shortest thinking it will do.';
  }
  // Credit errors are matched on the text as well as the status, because the
  // status is not reliable: a credit failure that arrives as a 200-with-`{error}`
  // carries a non-numeric code and reaches here as throwIfErrorPayload's 502
  // stand-in, which would otherwise read "provider error, usually transient".
  const credits = creditError(status, details);
  if (credits) return credits;
  // A video job the provider made and then withheld comes back as a failed job,
  // which the run path reports as a 502. It is a content-filter result, not a
  // transient error — the identical request may pass on a retry (Grok Imagine
  // Video 1.5 Lite did, on the-clown-in-the-storm-drain), and it is still billed.
  if (/content moderation|content_filter|moderation/i.test(details)) {
    return `Rejected by content moderation — ${firstLine.replace(/[.\s]+$/, "")}. Billed anyway on some providers; a retry may pass.`;
  }
  switch (status) {
    case 429:
      return "Rate-limited / overloaded (429) — the endpoint (often a free one) is busy. Wait a moment and retry, or pick a paid model.";
    case 404:
      return "No endpoints available (404) — this model isn't currently servable on OpenRouter (or its id changed).";
    case 401:
      return "Auth error — check OPENROUTER_API_KEY.";
    // 403 is NOT a key problem, and saying it is sends you to the one place the
    // answer isn't. Measured 2026-08-21: both `thinkingmachines/inkling:free`
    // and `…inkling-small:free` return 403 "only available on agentic harnesses
    // — try plugging it into a coding agent or productivity app listed on
    // https://openrouter.ai/apps". A working key, a servable model, and an
    // account rule that this app does not satisfy. Batch plans against those
    // slugs printed "check OPENROUTER_API_KEY" sixteen times over.
    //
    // The body text always names the actual restriction, so lead with it and
    // only fall back to a label when there is nothing to quote.
    case 403:
      return firstLine
        ? `Access denied (403) — ${firstLine}`
        : "Access denied (403) — the key is fine, but your account may not be allowed to use this model.";
    case 408:
    case 504:
      return "Upstream timeout — the provider took too long. Try again.";
    default:
      // With upstream text, the headline names who failed ("Mistral (503):
      // Service unavailable.") — a bare "Provider error (503)" on 2026-10-06 was
      // read as OpenRouter running out of credits, which is a 402, never a 5xx.
      if (typeof status === "number" && status >= 500)
        return lines.length > 1
          ? `${firstLine.replace(/[.\s]+$/, "")} — provider-side, usually transient. Try again.`
          : `Provider error (${status}) — usually transient. Try again.`;
      // undici's whole message when the connection closes mid-body. Three
      // Mistral attempts on last-one-standing died this way after 82–205 s.
      if (!status && /^terminated$/i.test(firstLine))
        return 'Connection closed mid-response ("terminated") — OpenRouter or the provider dropped the stream before the answer finished. Try again.';
      // Everything else: the upstream text says it better than any label we
      // could invent, so lead with its first line. The full text — including
      // the earlier attempts OpenRouter made — is rendered underneath.
      if (!firstLine) return status ? `Request failed (${status}).` : "Request failed.";
      // When the upstream text is there it already names the provider and the
      // code, so it stands on its own; otherwise say which status came back.
      return lines.length > 1 ? firstLine : `${firstLine}${status ? ` (${status})` : ""}`;
  }
}

// Catalog filters per challenge type — which models make sense to fan out to.
// Mirrors ModelPickerModal.modalityFilters.
//
// `clipKind` only matters on a "vision-clip" challenge, where what the model
// must accept depends on what was actually loaded: an .mp4 needs video input,
// an .mp3 needs audio input, and those are different (overlapping) sets — the
// Gemini family does both, Qwen3.x-VL takes video but is deaf, GPT-4o-audio
// hears but can't watch. The arena re-queries when the loaded clip changes, so
// the picker always lists models that can actually take the file on screen.
export function arenaCatalogQuery(challengeType: string, clipKind?: ClipKind | null): string {
  switch (normalizeChallengeType(challengeType)) {
    case "vision-image":
    case "vision-frame":
      return "inputModality=image&outputModality=text";
    case "vision-clip":
      return clipKind === "audio"
        ? "inputModality=audio&outputModality=text"
        : "inputModality=video&outputModality=text";
    case "image":
      return "outputModality=image";
    case "video":
      return "outputModality=video";
    case "tts":
      return "outputModality=audio";
    default:
      return "outputModality=text";
  }
}

// Catalog filter for the *judge* picker — deliberately not arenaCatalogQuery.
//
// An entrant and a judge need opposite things on a generative challenge. The
// entrant list for an `image` challenge is `outputModality=image` (models that
// can draw); the judge for that same challenge must *read* the drawings, so it
// needs `inputModality=image&outputModality=text`. Reusing the entrant query
// there would offer a list of image generators as judges, none of which can
// return a word of review.
//
// Everywhere else the two happen to agree, but they agree for different
// reasons, and one query serving both is how they would quietly drift apart.
export function judgeCatalogQuery(challengeType: string, clipKind?: ClipKind | null): string {
  switch (normalizeChallengeType(challengeType)) {
    case "vision-image":
    case "vision-frame":
    case "image":
      return "inputModality=image&outputModality=text";
    case "vision-clip":
      return clipKind === "audio"
        ? "inputModality=audio&outputModality=text"
        : "inputModality=video&outputModality=text";
    case "tts":
      return "inputModality=audio&outputModality=text";
    default:
      return "outputModality=text";
  }
}

// ─── Picker filtering (inline list + Browse modal) ──────────────────────────
//
// The API already returns rankCatalog order (newest generation per active
// vendor first, aliases last). But a busy vendor's block runs deep — you can
// scroll past all of OpenAI's back-catalog (openai/o1 …) before reaching a
// newer rival like x-ai/grok-4.5. So on top of the rank we sink "stale" models
// (older than STALE_MODEL_DAYS) below the fresh ones when nothing is typed, and
// let the user type tokens — an age limit ("> 200 days") and/or "chinese" — to
// narrow the list. Tokens compose ("chinese > 100 days").

// Models older than this many days sink below the fresh ones with no filter
// typed. Nothing is hidden — stale models just move down, and a typed age
// filter wins.
//
// The threshold is per bucket because listing cadence is not the same across
// modalities. Text models re-list constantly, so ~4 months is old enough to
// rarely be the pick you'd reach for on camera. Image and audio models don't:
// at 120 days, 12 of the 40 image entries sank — including *all* of Flux 2,
// Seedream 4.5, GPT-5-Image and Gemini 2.5/3-Pro-Image, i.e. roughly a third of
// the real contenders were below the fold with nothing typed. A year matches
// how those catalogs actually move.
export const STALE_MODEL_DAYS: Record<PresetBucket, number> = {
  text: 120,
  vision: 120,
  // Video/audio-input models are a small, slow-moving catalog (dozens, not
  // hundreds) — a 120-day cut would sink most of the real contenders.
  clip: 365,
  image: 365,
  audio: 365,
  video: 365,
};

// Leading '>' marks an age constraint anywhere in the box; unit word optional.
// Longer alternative first so "days" isn't matched as bare "d" (leaving "ays").
const AGE_FILTER_RE = />\s*(\d+)\s*(?:days?|d)?\b/i;

// The "chinese" token (whole word, anywhere in the box) narrows to the Chinese
// labs below — a shortcut for the head-to-head "Western frontier vs Chinese
// challenger" framing, since these ship under distinct vendor prefixes.
//
// Keep this list covering *every* Chinese vendor prefix in the OpenRouter feed,
// not just the text-model ones. It originally listed only the six LLM labs,
// which made "chinese" return nothing at all on image/video/TTS challenges —
// the media models ship under different prefixes (bytedance-seed for Seedream,
// alibaba for Wan, kwaivgi for Kling, …). Re-check after a `pnpm db:sync-models`
// that adds a new vendor.
const CHINESE_FILTER_RE = /\bchinese\b/i;
const CHINESE_VENDORS = new Set([
  "01-ai",
  "alibaba", // Wan / HappyHorse video
  "baai", // Beijing Academy of AI
  "baidu", // ERNIE
  "bytedance", // Seedance video, UI-TARS
  "bytedance-seed", // Seed VLMs, Seedream image
  "deepseek",
  "inclusionai", // Ant Group (Ling / Ring)
  "kwaipilot", // Kuaishou
  "kwaivgi", // Kuaishou (Kling video)
  "meituan",
  "minimax", // incl. Hailuo video, Speech TTS
  "moonshotai",
  "qwen", // Alibaba
  "stepfun",
  "tencent", // Hunyuan
  "xiaomi",
  "z-ai", // Zhipu
]);

// Router aliases are listed as `~vendor/model-latest`; strip the marker so they
// classify under the same vendor as the concrete ids.
function vendorOf(id: string): string {
  const vendor = id.includes("/") ? id.slice(0, id.indexOf("/")) : id;
  return vendor.startsWith("~") ? vendor.slice(1) : vendor;
}

export function isChineseModel(id: string): boolean {
  return CHINESE_VENDORS.has(vendorOf(id).toLowerCase());
}

// A parsed picker filter. `text` is the leftover lowercased free-text query
// (id / name / …); `maxAgeDays` is set when an age token like "> 200 days" was
// typed — "show models no older than 200 days" (the '>' reads "newer than N
// days ago"); `chineseOnly` when the "chinese" token was typed. All compose
// ("chinese gpt > 30 days" is unusual but valid).
export type PickerFilter = { text: string; maxAgeDays: number | null; chineseOnly: boolean };

export function parsePickerFilter(raw: string): PickerFilter {
  let rest = raw;
  const ageMatch = rest.match(AGE_FILTER_RE);
  const maxAgeDays = ageMatch ? Number(ageMatch[1]) : null;
  if (ageMatch) rest = rest.replace(ageMatch[0], " ");
  const chineseOnly = CHINESE_FILTER_RE.test(rest);
  if (chineseOnly) rest = rest.replace(CHINESE_FILTER_RE, " ");
  return { text: rest.trim().toLowerCase(), maxAgeDays, chineseOnly };
}

// Age of a model in days from its OpenRouter listing date (ISO string). A bad /
// missing date counts as brand-new (0) so a parse glitch never hides a model.
export function modelAgeDays(openrouterCreatedAt: string, now = Date.now()): number {
  const t = Date.parse(openrouterCreatedAt);
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, (now - t) / 86_400_000);
}

// Apply a picker filter box to a rank-ordered catalog: optional age hard-limit,
// optional "chinese" vendor narrowing, optional free-text match, and — unless a
// text or age filter already narrows things — a stable stale-sink so ancient
// models drop to the bottom without being hidden. (The "chinese" token still
// gets the stale-sink: it's a broad category, so floating fresh labs up helps.)
// Filtering and the partition are stable, so rankCatalog order survives within.
//
// `bucket` picks the stale threshold (see STALE_MODEL_DAYS) and should be the
// challenge's own bucket, so an image picker isn't judged on text cadence.
export function applyPickerFilter<T extends { id: string; openrouterCreatedAt: string }>(
  models: T[],
  raw: string,
  matchesText: (model: T, query: string) => boolean,
  bucket: PresetBucket = "text",
  now = Date.now()
): T[] {
  const { text, maxAgeDays, chineseOnly } = parsePickerFilter(raw);
  let list = models;
  if (maxAgeDays != null)
    list = list.filter((m) => modelAgeDays(m.openrouterCreatedAt, now) <= maxAgeDays);
  if (chineseOnly) list = list.filter((m) => isChineseModel(m.id));
  if (text) list = list.filter((m) => matchesText(m, text));
  if (text || maxAgeDays != null) return list;
  // Nothing narrowing typed: keep rank order but float fresh models above stale.
  const staleAfterDays = STALE_MODEL_DAYS[bucket];
  const fresh: T[] = [];
  const stale: T[] = [];
  for (const m of list)
    (modelAgeDays(m.openrouterCreatedAt, now) > staleAfterDays ? stale : fresh).push(m);
  return [...fresh, ...stale];
}

// Extract output media from a run payload's first-turn artifacts (the shape
// POST /api/runs and /api/runs/stream return). Input-frame artifacts are
// run-level (no turnId), so everything here is model output.
//
// `pages` are `html` artifacts extracted from the answer by lib/htmlArtifact.ts
// — a code challenge's actual deliverable. They carry inline `content` rather
// than a `url`, which is why the url guard is per-branch and not at the top of
// the loop: hoisting it would silently drop every page.
export function mediaFromTurnArtifacts(
  artifacts: Array<{ type: string; url: string | null; content?: string | null }> | undefined
): { images: string[]; audio: string[]; pages: string[]; videos: string[] } {
  const images: string[] = [];
  const audio: string[] = [];
  const pages: string[] = [];
  const videos: string[] = [];
  for (const a of artifacts ?? []) {
    if (a.type === "image" && a.url) images.push(a.url);
    else if (a.type === "video" && a.url) videos.push(a.url);
    else if (a.type === "audio" && a.url) audio.push(a.url);
    else if ((a.type === "html" || a.type === "iframe") && a.content) pages.push(a.content);
  }
  return { images, audio, pages, videos };
}

// ─── Split verdicts ─────────────────────────────────────────────────────────
//
// A prompt that asks for its answer under headings ("## Visuals" / "## Audio")
// is asking two questions at once, and the interesting thing on camera is
// comparing the *same* heading across models — "who noticed the mic clipping?"
// Rendered as one blob of prose that comparison is buried in a paragraph, so
// when an answer turns out to be sectioned the column renders it as stacked,
// labelled panes instead.
//
// Purely opportunistic: no sections found → null → the caller renders the plain
// Markdown it always did. Nothing about a challenge declares that its answers
// are sectioned, which is deliberate — the prompt is the only place that
// decides, so changing the bit is editing the prompt, not the schema.

export type VerdictSection = {
  /** Heading text, or null for content that appeared before the first heading. */
  heading: string | null;
  body: string;
};

// A heading line: ATX ("## Audio", up to 4 levels) or a line that is entirely
// bold ("**Audio**"), since models emit the latter about as often when asked
// for sections. Trailing colons are trimmed — "**Audio:**" is the same heading.
const ATX_HEADING_RE = /^\s{0,3}#{1,4}\s+(.+?)\s*#*\s*$/;
const BOLD_HEADING_RE = /^\s*\*\*(.+?)\*\*\s*:?\s*$/;

function headingOf(line: string): string | null {
  const atx = line.match(ATX_HEADING_RE);
  if (atx) return atx[1].replace(/\s*:\s*$/, "").trim() || null;
  const bold = line.match(BOLD_HEADING_RE);
  if (bold) return bold[1].replace(/\s*:\s*$/, "").trim() || null;
  return null;
}

// Split an answer into its headed sections. Returns null unless there are at
// least two headed sections — a single heading is just a title, not a split,
// and splitting on it would put the whole answer in one pane with a redundant
// label above it.
export function splitVerdictSections(text: string): VerdictSection[] | null {
  const lines = text.split(/\r?\n/);
  const sections: VerdictSection[] = [];
  let current: VerdictSection | null = null;
  let headed = 0;

  // Fenced code blocks are content, not structure: a "# comment" inside one is
  // not a heading, and neither is a bold line in an example.
  let inFence = false;

  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;

    const heading = inFence ? null : headingOf(line);
    if (heading) {
      current = { heading, body: "" };
      sections.push(current);
      headed++;
      continue;
    }
    if (!current) {
      // Preamble before any heading — kept, unlabelled, so nothing is dropped.
      current = { heading: null, body: "" };
      sections.push(current);
    }
    current.body += (current.body ? "\n" : "") + line;
  }

  if (headed < 2) return null;
  // Drop sections that ended up empty (e.g. two headings back to back), but
  // keep a headed one with no body — "## Audio" followed by nothing is itself
  // the finding, and silently hiding it would misrepresent the answer.
  return sections.filter((s) => s.heading !== null || s.body.trim().length > 0);
}

// Letters for blind mode ("Model A", "Model B", …).
export function blindLabelFor(index: number): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  return `Model ${letters[index % letters.length]}${index >= 26 ? Math.floor(index / 26) : ""}`;
}

// Fisher–Yates shuffle (blind-mode letter assignment must not follow the
// lineup order, or the first chip always maps to "Model A").
export function shuffled<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
