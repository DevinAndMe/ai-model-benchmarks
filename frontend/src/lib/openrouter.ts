import OpenAI from "openai";
import { prisma } from "@/lib/db";
import {
  supportsReasoning,
  type ReasoningEffort,
} from "@/lib/reasoningEffort";
import { isTunedModel, resolveTunedRequest } from "@/lib/tunedModels";

// OpenRouter uses an OpenAI-compatible API
const openrouter = new OpenAI({
  baseURL: "https://openrouter.ai/api/v1",
  apiKey: process.env.OPENROUTER_API_KEY ?? "",
  defaultHeaders: {
    "HTTP-Referer": process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3058",
    "X-Title": process.env.NEXT_PUBLIC_SITE_NAME ?? "Johanna Benchmarks",
  },
});

export type ChatRole = "system" | "user" | "assistant";
export type ChatMessage = { role: ChatRole; content: string };

// Two calling styles are supported:
//   1. Single-prompt convenience: pass `prompt` (+ optional `systemPrompt`).
//   2. Multi-turn: pass a prebuilt `messages[]`. When present, `prompt` /
//      `systemPrompt` are ignored.
export type RunModelParams = {
  model: string;
  prompt?: string;
  systemPrompt?: string;
  messages?: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  /**
   * How hard to ask the model to think, sent as OpenRouter's unified
   * `reasoning: { effort }`. Undefined/null sends no field at all, which leaves
   * the provider's own default in force — the behaviour of every call this app
   * made before the parameter existed.
   *
   * Sent VERBATIM: this function does not check whether the model takes it. Use
   * `resolveReasoningEffort()` below to decide the value, so the same rule
   * applies everywhere and a run row records what actually went out.
   *
   * Note the interaction with `maxTokens`: thinking is spent from that same
   * allowance and spent first (see DEFAULT_MAX_OUTPUT_TOKENS), so raising this
   * without raising the budget is how a model returns an empty answer.
   */
  reasoningEffort?: ReasoningEffort | null;
  /**
   * Send the request to one OpenRouter endpoint only, named by its tag, such as
   * "deepinfra/bf16". Fallbacks are off, so a host that is down returns an error
   * and never a quiet answer from somewhere else. The tag fixes the quantization.
   * Host defaults differ: on 2026-11-04 qwen3.5-9b used 0 reasoning tokens on
   * PrimeIntellect and 1,242 on Darkbloom for the same prompt.
   */
  hostPin?: string;
  /** Requested output modalities — pass ["image","text"] for image gen. */
  modalities?: Array<"text" | "image" | "audio">;
  /**
   * Input images to attach to the user prompt (vision tasks). Only honored with
   * the single-prompt calling style; ignored when `messages[]` is supplied (build
   * the multimodal content into the messages yourself in that case). Each source
   * may be a data URL or an https URL — OpenRouter accepts both.
   */
  inputImages?: InlineImage[];
  /**
   * Input video clips, same calling-style rule as `inputImages`. Sent as
   * `video_url` parts; a public https URL is the sane choice (the provider
   * fetches it), though data URLs are accepted too. Note a video's *audio track*
   * rides along inside the clip — models with audio input (Gemini) hear it,
   * video-only ones (Qwen3.x-VL) just watch. See `inputAudio` for a separate
   * audio file.
   */
  inputVideos?: InlineVideo[];
  /**
   * Input audio clips, same calling-style rule as `inputImages`. Unlike images
   * and video these must be inlined as base64 — OpenRouter does not accept a URL
   * for audio — so callers hold the bytes, not a link. See
   * `lib/mediaInput.ts:inlineAudioFromUrl`, which does that fetch-and-encode.
   */
  inputAudio?: InlineAudio[];
};

export type InlineImage = {
  // Either a data URL ("data:image/png;base64,...") or an https URL.
  source: string;
  mimeType: string | null;
};

// Same shape as InlineImage (a URL plus its type) — distinct alias so a call
// site can't quietly hand a video to the image parameter.
export type InlineVideo = InlineImage;

export type InlineAudio = {
  /** Raw base64 of the audio file — NOT a data URL (no "data:…;base64," prefix). */
  data: string;
  /** OpenRouter's format tag: wav | mp3 | aiff | aac | ogg | flac | m4a | pcm16 | pcm24. */
  format: string;
};

export type RunModelResult = {
  response: string;
  /**
   * The model's *thinking*, when the provider exposes it — and the reason this
   * field exists is a failure it would have explained.
   *
   * Reasoning tokens are spent from the same `max_tokens` budget as the answer,
   * and they are spent first. A reasoning model given too small a ceiling for the
   * task therefore returns `finish_reason: "length"` with `content: ""` — it
   * never got to the answer. On the first live `translate-video-titles` round
   * two entrants came back exactly like that, and because only `content` was read the Arena
   * showed "(no text returned)" for both: a harness limit, displayed as two
   * models producing nothing.
   *
   * One of them had written 26,000 characters of reasoning that the app already
   * had in hand and threw away. Never again: it is captured here, shown when
   * there is no answer to show, and labelled as reasoning rather than as an
   * answer — it is not what the model chose to say, and it must never be scored
   * as if it were.
   *
   * Empty string when the provider returns none (most non-reasoning models, and
   * the ones that keep their reasoning encrypted).
   */
  reasoningText: string;
  /**
   * The model's written refusal, when it declined. Empty for every ordinary
   * answer. Kept separate from `response` so it is never scored as the answer —
   * see extractRefusal.
   */
  refusalText: string;
  images: InlineImage[];
  /** Generated video clips (video challenges), as data URLs. Absent elsewhere. */
  videos?: InlineImage[];
  inputTokens: number;
  outputTokens: number;
  /** Hidden reasoning tokens (reasoning models). Billed as output; 0 if none. */
  reasoningTokens: number;
  /** Prompt tokens served from cache (cheaper). 0 if none/unknown. */
  cachedInputTokens: number;
  /** Grand total tokens (provider-reported, else input+output). */
  totalTokens: number;
  /**
   * Wall-clock time the call took, or **null for "nobody measured it"**.
   *
   * Null is not a theoretical case: a batched result has no measurable latency
   * on our side, and OpenRouter reports none on its side either — for a
   * generation with `origin: "batch-api"` the /api/v1/generation row comes back
   * with `latency`, `generation_time` and `moderation_latency` all null, and the
   * batch object's own `created_at`/`finalized_at` span is queue wait plus every
   * other request in the submission. See lib/openrouterBatch.ts.
   *
   * It must stay nullable rather than defaulting to 0, because 0 is a *claim* —
   * it renders as "0.0s", which reads as an instant answer sitting next to
   * columns that took a minute. Null renders as "—".
   */
  durationMs: number | null;
  costUsd: number;
  // OpenRouter provenance — useful for tracing, debugging, and billing reconciliation.
  openrouterId: string | null;   // generation id; key for /api/v1/generation
  providerName: string | null;   // e.g. "Together", "Fireworks"
  resolvedModel: string | null;  // model OR routed to (may differ from requested)
  finishReason: string | null;   // "stop" | "length" | "content_filter" | "tool_calls" | ...
  rawResponse: unknown;          // full completion JSON
};

// OpenRouter returns image outputs on the assistant message as `images: [{type, image_url:{url}}]`.
// This helper normalizes that shape regardless of how the SDK types the response.
function extractImages(message: unknown): InlineImage[] {
  if (!message || typeof message !== "object") return [];
  const images = (message as { images?: unknown }).images;
  if (!Array.isArray(images)) return [];

  const out: InlineImage[] = [];
  for (const img of images) {
    if (!img || typeof img !== "object") continue;
    const i = img as { type?: string; image_url?: { url?: string } };
    const url = i.image_url?.url;
    if (typeof url !== "string" || !url) continue;

    let mimeType: string | null = null;
    const m = url.match(/^data:([^;]+);base64,/);
    if (m) mimeType = m[1];
    out.push({ source: url, mimeType });
  }
  return out;
}

// Pull the reasoning text off an assistant message.
//
// OpenRouter exposes it two ways and which one you get depends on the provider:
//   • `message.reasoning` — a plain string (Qwen, Gemini, DeepSeek, …).
//   • `message.reasoning_details[]` — typed parts. `reasoning.text` carries the
//     words; `reasoning.summary` a condensed version; `reasoning.encrypted` is
//     opaque by design (OpenAI's models) and there is nothing to show.
// Both may be present, in which case they say the same thing — so take the
// string, and fall back to joining whatever text-bearing parts exist.
function extractReasoning(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const m = message as { reasoning?: unknown; reasoning_details?: unknown };

  if (typeof m.reasoning === "string" && m.reasoning.trim()) return m.reasoning;

  if (Array.isArray(m.reasoning_details)) {
    const parts: string[] = [];
    for (const detail of m.reasoning_details) {
      if (!detail || typeof detail !== "object") continue;
      const d = detail as { text?: unknown; summary?: unknown };
      if (typeof d.text === "string" && d.text.trim()) parts.push(d.text);
      else if (typeof d.summary === "string" && d.summary.trim()) parts.push(d.summary);
    }
    return parts.join("\n\n");
  }

  return "";
}

// Pull the refusal off an assistant message.
//
// A model that declines carries `message.refusal` — a written explanation — with
// `content: null` and `finish_reason: "content_filter"`. Only `content` was ever
// read, so a refusal arrived as a blank column: the app had the sentence in hand
// and threw it away, which is the same failure `extractReasoning` exists to
// prevent, in a different field.
//
// It cost a real round. On `the-weekend-found-footage-movie`, Claude Fable 5
// (routed via Google Vertex) declined the whole prompt with "This request
// triggered restrictions on violative cyber content and was blocked under
// Anthropic's Usage Policy" — an interesting, quotable, on-camera result about a
// six-thousand-word prompt every other entrant answered. The round showed an
// empty box.
//
// A refusal is a RESULT, not an error: the model understood the request and
// chose not to answer, which is a fact about the model and belongs in the
// comparison. It is deliberately kept out of `response` so it can never be
// scored as though it were the answer.
export function extractRefusal(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const m = message as { refusal?: unknown };
  return typeof m.refusal === "string" && m.refusal.trim() ? m.refusal : "";
}

/**
 * Recover a refusal from a stored `Turn.rawResponse`.
 *
 * Same trick as usageFromRaw and reasoningFromRaw: the whole completion payload
 * is already persisted per turn, so every run recorded before this was captured
 * shows its refusal with no schema change and no re-run.
 */
/**
 * Turn a stored `Turn.rawResponse` into the object the *FromRaw helpers below
 * want, exactly once.
 *
 * Every one of them accepts `unknown` and JSON.parses only when handed a
 * string, which is convenient and quietly quadratic: the arena's session
 * restore called four of them per column, so a 24-column round parsed 2.35MB of
 * payload four times over. Parse here, pass the result to all four.
 *
 * Returns null for absent or unparseable input — which is what each helper
 * already falls back to on a failed parse, so the behavior is unchanged.
 */
export function parseRawResponse(raw: string | null | undefined): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function refusalFromRaw(raw: unknown): string {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return "";
    }
  }
  if (!obj || typeof obj !== "object") return "";
  const choices = (obj as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return "";
  return extractRefusal((choices[0] as { message?: unknown })?.message);
}

/**
 * Recover the reasoning text from a stored `Turn.rawResponse`.
 *
 * The same trick as usageFromRaw: the full completion payload is already
 * persisted per turn, so historical runs — including the ones recorded before
 * this was captured at all — can show their thinking without a schema change or
 * a re-run.
 */
export function reasoningFromRaw(raw: unknown): string {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return "";
    }
  }
  if (!obj || typeof obj !== "object") return "";
  const choices = (obj as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return "";
  const message = (choices[0] as { message?: unknown })?.message;
  return extractReasoning(message);
}

// Non-2xx from an OpenRouter endpoint we call with plain fetch (the images
// endpoint — the OpenAI SDK only covers chat/completions). Carries the status so
// summarizeRunModelError can surface it as `upstreamStatus` and the Arena can
// map it through friendlyError, exactly like an SDK APIError.
export class OpenRouterHttpError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = "OpenRouterHttpError";
    this.status = status;
    this.body = body;
  }
}

/**
 * The error a stored completion payload carries, if it carries one.
 *
 * Same trick as usageFromRaw and refusalFromRaw: `Turn.rawResponse` is the whole
 * payload, so a run recorded as `completed` back when a 200-with-`{error}` was
 * read as an empty answer (see throwIfErrorPayload) can still say what actually
 * happened, with nothing to migrate and no re-run. Empty for every ordinary
 * completion.
 */
export function errorFromRaw(raw: unknown): string {
  if (raw == null) return "";
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return "";
    }
  }
  if (!obj || typeof obj !== "object") return "";
  const err = (obj as { error?: unknown }).error;
  if (err == null) return "";
  if (typeof err === "object" && Object.keys(err as object).length === 0) return "";
  return unwrapRaw(err);
}

/**
 * Fail on a payload that carries an error where the answer should be.
 *
 * OpenRouter answers **HTTP 200 with `{ error: { message, code } }`** when a
 * generation dies after the response has been opened — an upstream timeout, a
 * provider aborting mid-generation, a file the provider could not fetch. There
 * is no `choices` array, the SDK does not throw (it was a 2xx), and every field
 * read off the completion below comes back empty: no text, no finish_reason, no
 * usage. The run was then persisted as `completed`, and the Arena column said
 * "Returned nothing at all — 0 output tokens, finish reason 'unknown'", blaming
 * the model for something the provider had said out loud. Two gemini-3.7-flash
 * columns on stream-audit-consultant recorded exactly that; `Turn.rawResponse`
 * had held `The operation was aborted (504)` the whole time, and a third had the
 * far more actionable "Failed to load video from … resolves to blocked IP".
 *
 * So an error payload is raised as the same OpenRouterHttpError a non-2xx
 * raises. That puts it on the failure path that already exists —
 * summarizeRunModelError → markRunFailed → an Arena column that prints the
 * provider's words verbatim and is picked up by "Retry failed" — instead of into
 * the record as an answer the model never gave.
 */
export function throwIfErrorPayload(payload: unknown): void {
  if (!payload || typeof payload !== "object") return;
  const err = (payload as { error?: unknown }).error;
  if (err == null) return;
  if (typeof err === "object" && Object.keys(err as object).length === 0) return;
  if (typeof err !== "object" && typeof err !== "string") return;
  // Non-numeric codes ("insufficient_quota") carry no status; 502 stands in, so
  // friendlyError still says "provider error, usually transient" rather than
  // inventing a client-side one.
  const status = pickCode(err, "code") ?? 502;
  throw new OpenRouterHttpError(
    unwrapRaw(err) || "OpenRouter returned an error with no message",
    status,
    payload
  );
}

// Produce a JSON-serializable summary of an error thrown from openrouter.chat.completions.create.
// The OpenAI SDK wraps HTTP errors as APIError with `status`, `message`, and `error` (server body).
// Anything else (network errors, JSON parse failures) gets a best-effort shape.
export type RunModelErrorMeta = {
  message: string;
  status?: number;
  code?: string | null;
  type?: string | null;
  body?: unknown;
};

export function summarizeRunModelError(err: unknown): RunModelErrorMeta {
  if (err instanceof OpenAI.APIError) {
    return {
      message: err.message,
      status: err.status,
      code: err.code ?? null,
      type: err.type ?? null,
      body: err.error ?? null,
    };
  }
  if (err instanceof OpenRouterHttpError) {
    return {
      message: err.message,
      status: err.status,
      code: null,
      type: null,
      body: err.body,
    };
  }
  if (err instanceof Error) return { message: err.message };
  return { message: typeof err === "string" ? err : "Unknown error" };
}

// ─── What actually went wrong, in the provider's own words ─────────────────
//
// OpenRouter's own error body says almost nothing: `message: "Provider returned
// error"` next to a status. The sentence that names the real problem belongs to
// the upstream provider and rides one level down, in `error.metadata.raw` —
// usually as a JSON *string* rather than an object. And when OpenRouter tried
// more than one endpoint, the earlier failures are in
// `metadata.previous_errors`, each with its own raw text: a 429 on Google AI
// Studio followed by a 400 from Google is two different problems and the second
// one alone is misleading.
//
// So: dig out every raw message there is, verbatim, and let the caller show
// them. Prettifying is not the job — "File content exceeded the size limit.
// max_bytes_fetched: 15728640" is ugly and it is also the whole answer.

/** One upstream failure: which provider, what status, what it actually said. */
export type UpstreamAttempt = {
  provider: string | null;
  status: number | null;
  /** The provider's raw text, unwrapped from whatever JSON it arrived in. */
  raw: string;
};

// metadata.raw is a string most of the time, an object sometimes, and a JSON
// string holding {error:{message}} in Google's case. Unwrap one level of JSON
// and pull a message out if there is one; otherwise hand back the text as-is.
function unwrapRaw(raw: unknown): string {
  if (raw == null) return "";
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text.startsWith("{") && !text.startsWith("[")) return text;
    try {
      const inner = unwrapRaw(JSON.parse(text));
      return inner || text;
    } catch {
      return text;
    }
  }
  if (typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const nested = obj.error;
    if (nested && nested !== raw) {
      const inner = unwrapRaw(nested);
      if (inner) return inner;
    }
    const message = pickString(obj, "message") ?? pickString(obj, "detail");
    if (message) return message;
    try {
      return JSON.stringify(raw);
    } catch {
      return "";
    }
  }
  return String(raw);
}

// Status codes arrive as numbers in some fields and strings in others
// (`provider_error_code: "400"`), so take either.
function pickCode(obj: unknown, key: string): number | null {
  if (!obj || typeof obj !== "object") return null;
  const v = (obj as Record<string, unknown>)[key];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && /^\d+$/.test(v)) return Number(v);
  return null;
}

/**
 * Every upstream message carried by an error, newest attempt first.
 *
 * Empty when the error never reached a provider (a network failure, a bad
 * request we built ourselves) — the caller still has `meta.message`.
 */
export function upstreamAttempts(meta: RunModelErrorMeta): UpstreamAttempt[] {
  // Two shapes reach here. The OpenAI SDK hands us the body's inner `error`
  // object ({ message, code, metadata }); our own fetch paths (images, batch)
  // carry the whole response ({ error: { … } }). Take either.
  const body = meta.body as
    | { message?: unknown; metadata?: unknown; error?: { metadata?: unknown } }
    | null
    | undefined;
  const metadata = ((body?.metadata ?? body?.error?.metadata) ?? null) as Record<
    string,
    unknown
  > | null;
  if (!metadata) return [];

  const attempts: UpstreamAttempt[] = [];
  const raw = unwrapRaw(metadata.raw);
  // Moderation refusals carry `reasons` instead of a raw provider body.
  const reasons = Array.isArray(metadata.reasons) ? metadata.reasons.join(", ") : "";
  const first = raw || (reasons ? `flagged: ${reasons}` : "");
  if (first) {
    attempts.push({
      provider: pickString(metadata, "provider_name"),
      status: pickCode(metadata, "provider_error_code") ?? meta.status ?? null,
      raw: first,
    });
  }

  const previous = metadata.previous_errors;
  if (Array.isArray(previous)) {
    for (const entry of previous) {
      if (!entry || typeof entry !== "object") continue;
      const rec = entry as Record<string, unknown>;
      const text = unwrapRaw(rec.raw) || pickString(rec, "message") || "";
      if (!text) continue;
      attempts.push({
        provider: pickString(rec, "provider_name"),
        status: pickCode(rec, "code"),
        raw: text,
      });
    }
  }
  return attempts;
}

/**
 * The full failure as one block of text: OpenRouter's line, then each upstream
 * attempt verbatim. This is what gets stored on `Run.errorMessage` and returned
 * as `details`, because "400 Provider returned error" on its own has never once
 * been enough to fix anything.
 */
export function formatRunModelError(meta: RunModelErrorMeta): string {
  const lines: string[] = [meta.message];
  const attempts = upstreamAttempts(meta);
  for (let i = 0; i < attempts.length; i++) {
    const a = attempts[i];
    const label = [
      i === 0 ? "" : "earlier attempt — ",
      a.provider ?? "provider",
      a.status ? ` (${a.status})` : "",
    ].join("");
    lines.push(`${label}: ${a.raw}`);
  }
  if (attempts.length === 0 && meta.body) {
    // No provider metadata — unwrap whatever the body does say, and append it
    // only when it isn't already the message we're leading with. (JSON dump if
    // it isn't a message at all: better ugly than swallowed.)
    const text = unwrapRaw(meta.body);
    if (text && !meta.message.includes(text)) lines.push(text);
  }
  return lines.join("\n\n");
}

/**
 * The best failure text available for a run row already in the database.
 *
 * `errorMessage` is now written by formatRunModelError, but every run that
 * failed before this existed stored only OpenRouter's one-liner — while
 * `externalMeta` kept the whole structure. So re-derive from the meta when it is
 * there, and fall back to the stored line when it isn't. Nothing to migrate: the
 * information was always on the row, it just wasn't being read.
 */
export function storedRunError(run: {
  errorMessage: string | null;
  externalMeta: string | null;
}): string | null {
  if (run.externalMeta) {
    try {
      const meta = JSON.parse(run.externalMeta) as RunModelErrorMeta;
      if (meta && typeof meta.message === "string" && meta.message) {
        const full = formatRunModelError(meta);
        // Only prefer it when it actually says more — an ingest row's
        // externalMeta is something else entirely and must not overwrite a
        // perfectly good message.
        if (full.length >= (run.errorMessage?.length ?? 0)) return full;
      }
    } catch {
      /* not our shape — the stored line stands */
    }
  }
  return run.errorMessage;
}

/**
 * The upstream status of a run row already in the database, so a restored
 * Arena column can headline its failure through friendlyError the way a live
 * one does. externalMeta has it when the row was written by the run route;
 * otherwise the SDK's "402 This request …" prefix on the message does.
 */
export function storedRunErrorStatus(run: {
  errorMessage: string | null;
  externalMeta: string | null;
}): number | null {
  if (run.externalMeta) {
    try {
      const status = (JSON.parse(run.externalMeta) as RunModelErrorMeta)?.status;
      if (typeof status === "number" && Number.isFinite(status)) return status;
    } catch {
      /* not our shape — fall through to the message */
    }
  }
  const match = run.errorMessage?.match(/^\s*(\d{3})\s/);
  return match ? Number(match[1]) : null;
}

/** Which provider actually rejected the call, when the error names one. */
export function upstreamProviderName(meta: RunModelErrorMeta): string | null {
  return upstreamAttempts(meta)[0]?.provider ?? null;
}

function pickString(obj: unknown, key: string): string | null {
  if (!obj || typeof obj !== "object") return null;
  const v = (obj as Record<string, unknown>)[key];
  return typeof v === "string" && v ? v : null;
}

function pickNumber(obj: unknown, key: string): number | null {
  if (!obj || typeof obj !== "object") return null;
  const v = (obj as Record<string, unknown>)[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function nestedNumber(obj: unknown, k1: string, k2: string): number {
  if (!obj || typeof obj !== "object") return 0;
  return pickNumber((obj as Record<string, unknown>)[k1], k2) ?? 0;
}

// Normalized token breakdown from an OpenRouter/OpenAI `usage` object. Captures
// the headline counts plus the nested details (reasoning, cached) that are easy
// to miss but interesting to surface.
export type UsageDetails = {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
};

export function extractUsage(usage: unknown): UsageDetails {
  const inputTokens = pickNumber(usage, "prompt_tokens") ?? 0;
  const outputTokens = pickNumber(usage, "completion_tokens") ?? 0;
  const totalReported = pickNumber(usage, "total_tokens") ?? 0;
  return {
    inputTokens,
    outputTokens,
    reasoningTokens: nestedNumber(usage, "completion_tokens_details", "reasoning_tokens"),
    cachedInputTokens: nestedNumber(usage, "prompt_tokens_details", "cached_tokens"),
    totalTokens: totalReported || inputTokens + outputTokens,
  };
}

// Pull a UsageDetails out of a stored Turn.rawResponse (JSON string or object).
// Lets us surface reasoning/cached tokens for historical runs without a schema
// change — the full completion (including usage) is already persisted per turn.
export function usageFromRaw(raw: unknown): UsageDetails {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return extractUsage(undefined);
    }
  }
  const usage =
    obj && typeof obj === "object" ? (obj as Record<string, unknown>).usage : undefined;
  return extractUsage(usage);
}

// Pick the `modalities` array for an OpenRouter request, given the challenge
// type and the model id. OpenRouter treats `modalities` as an *intersection*
// requirement — `["image","text"]` means "I want both image AND text in the
// response," which fails for pure-image models like Flux. So we look up the
// model's actual outputModalities from our cache and intersect with what the
// challenge needs. Returns undefined for plain-text challenges (the default).
//
// Only meaningful for models on the chat/completions path. A pure-image model
// never gets here — runModel diverts it to the images endpoint, which has no
// `modalities` field (see usesImagesEndpoint). The routes still call this to
// decide whether a challenge can token-stream at all.
export async function resolveModalities(
  modelId: string,
  challengeType: string
): Promise<Array<"text" | "image" | "audio"> | undefined> {
  // Text challenges: use the API default (no `modalities` field).
  if (challengeType !== "image" && challengeType !== "tts") return undefined;

  const required: "image" | "audio" = challengeType === "image" ? "image" : "audio";

  const cached = await prisma.openRouterModel.findUnique({
    where: { id: modelId },
    select: { outputModalities: true },
  });

  // Fallback when we have no cache entry: send only the required modality.
  // This matches Flux-style image-only models and is a safe default.
  if (!cached) return [required];

  let parsed: unknown;
  try {
    parsed = JSON.parse(cached.outputModalities);
  } catch {
    return [required];
  }
  if (!Array.isArray(parsed)) return [required];

  const supported = parsed.filter(
    (m): m is "text" | "image" | "audio" =>
      m === "text" || m === "image" || m === "audio"
  );

  if (!supported.includes(required)) {
    // Model can't produce what the challenge needs — let OpenRouter reject
    // with a clear error rather than silently passing wrong modalities.
    return [required];
  }

  return supported;
}

/**
 * Decide the reasoning effort for one call — the single place that rule lives.
 *
 * The chain is the same shape as the token budget's: an explicit request from
 * the caller wins, else the challenge's own setting, else null (send nothing,
 * take the provider's default).
 *
 * On top of that it drops an effort the model can't use. This matters because
 * effort is chosen once for a whole Arena lineup while a lineup is a mixed bag —
 * an image generator or a small non-reasoning model has no opinion about
 * thinking, and sending it one would put a value in that run's record that
 * changed nothing about the answer. A model missing from the catalog keeps the
 * requested effort: the operator asked for it explicitly, and OpenRouter drops
 * parameters a provider can't use anyway.
 *
 * The returned value is what the caller must BOTH send and store on the Run, so
 * that `Run.reasoningEffort` always means "this went on the wire".
 */
export async function resolveReasoningEffort(
  modelId: string,
  requested: ReasoningEffort | null | undefined,
  challengeDefault: ReasoningEffort | null | undefined
): Promise<ReasoningEffort | null> {
  const effort = requested ?? challengeDefault ?? null;
  if (!effort) return null;

  const cached = await prisma.openRouterModel.findUnique({
    where: { id: modelId },
    select: { supportedParameters: true },
  });
  if (!cached) return effort; // unknown model — honour the explicit ask

  let parsed: unknown;
  try {
    parsed = JSON.parse(cached.supportedParameters);
  } catch {
    return effort;
  }
  if (!Array.isArray(parsed)) return effort;

  return supportsReasoning(parsed.filter((p): p is string => typeof p === "string"))
    ? effort
    : null;
}

// ─── The images endpoint ────────────────────────────────────────────────────
//
// OpenRouter serves image models from two different endpoints, and picking the
// wrong one is a hard 404 ("… is an image generation model and cannot be used
// with the chat/completions endpoint"):
//
//   - Models that output BOTH image and text (Gemini *-image, GPT-5-Image, …)
//     are normal chat models that happen to attach images to the assistant
//     message. They go through chat/completions like everything else.
//   - Models whose only output is an image (Flux 2, Seedream 4.5, GPT-Image-1/2,
//     Recraft, Krea, Riverflow, MAI-Image, Grok-Imagine) are served ONLY by
//     POST /api/v1/images. There is no message to complete, so chat/completions
//     rejects them outright.
//
// `output_modalities === ["image"]` (image, no text) is the discriminator. It
// was checked against OpenRouter's authoritative `GET /api/v1/images/models`
// list and agreed on all 29 image-only models, with no false positives among
// the 9 dual-modality ones. It also degrades safely: a model we have no cache
// entry for keeps the chat path, which is the pre-existing behaviour.
//
// Note the catalog sync pulls `?output_modalities=all`, a superset of the
// chat-servable feed — which is why these models are in the picker at all.
export async function usesImagesEndpoint(modelId: string): Promise<boolean> {
  const cached = await prisma.openRouterModel.findUnique({
    where: { id: modelId },
    select: { outputModalities: true },
  });
  if (!cached) return false; // unknown model — leave it on the chat path

  let parsed: unknown;
  try {
    parsed = JSON.parse(cached.outputModalities);
  } catch {
    return false;
  }
  if (!Array.isArray(parsed)) return false;
  return parsed.includes("image") && !parsed.includes("text");
}

// One generated image from POST /api/v1/images. Images come back base64-encoded
// in `b64_json` with a `media_type`; a `url` variant is tolerated in case a
// provider returns one.
type ImageApiDatum = { b64_json?: unknown; url?: unknown; media_type?: unknown };

function imagesFromImageApi(data: unknown): InlineImage[] {
  if (!Array.isArray(data)) return [];
  const out: InlineImage[] = [];
  for (const item of data) {
    if (!item || typeof item !== "object") continue;
    const d = item as ImageApiDatum;
    const mimeType = typeof d.media_type === "string" ? d.media_type : null;
    if (typeof d.b64_json === "string" && d.b64_json) {
      // storeGeneratedImage takes a data URL or an https URL, same as the
      // chat path — so wrap the raw base64 into a data URL here.
      out.push({ source: `data:${mimeType ?? "image/png"};base64,${d.b64_json}`, mimeType });
    } else if (typeof d.url === "string" && d.url) {
      out.push({ source: d.url, mimeType });
    }
  }
  return out;
}

// The last user-authored text in a messages[] array — the images endpoint takes
// a single `prompt`, so a multi-turn conversation collapses to its latest ask.
function lastUserText(messages: ChatMessage[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") return messages[i].content;
  }
  return undefined;
}

// Generate an image via POST /api/v1/images, returning the same RunModelResult
// as runModel so every caller (both run routes, persistFirstTurn, the Arena
// columns) stays provider- and endpoint-agnostic.
//
// The request is kept deliberately minimal — `model`, `prompt`, `n: 1`. The
// endpoint also accepts resolution / aspect_ratio / quality / output_format /
// seed / background, but support varies per model (see
// GET /api/v1/images/models/<id>/endpoints), and an unsupported parameter is an
// error rather than something ignored. Model + prompt + n=1 is the subset every
// image model accepts. `max_tokens` and `temperature` are meaningless here and
// are dropped.
export async function runImageModel(params: RunModelParams): Promise<RunModelResult> {
  const start = Date.now();

  const prompt =
    typeof params.prompt === "string"
      ? params.prompt
      : params.messages && params.messages.length > 0
        ? lastUserText(params.messages)
        : undefined;
  if (typeof prompt !== "string") {
    throw new Error("runImageModel: must provide either `messages` or `prompt`");
  }

  const body: Record<string, unknown> = { model: params.model, prompt, n: 1 };
  // Reference images (image-to-image, editing, style transfer).
  //
  // Each reference is a CONTENT PART, not a bare URL — the same
  // { type, image_url: { url } } shape the chat path sends. This was guessed
  // wrong when the field was first written: it sent `img.source` directly and
  // every image-only model rejected the request with
  //
  //   { "path": ["input_references", 0], "code": "invalid_type",
  //     "message": "Invalid input: expected object, received string" }
  //
  // measured 2026-08-26 on the-cat-on-the-sofa round f1a920c1, where all seven
  // /api/v1/images entrants failed identically and the one chat-path model
  // (gemini-3-pro-image) succeeded — which is exactly what a bug confined to
  // this function looks like from the outside.
  //
  // Whether a reference is optional or required is per MODEL, not per request:
  // the Recraft V4 Styles family advertises input_references with a minimum of
  // 1 and cannot be called without one. Check supported_parameters on
  // GET /api/v1/images/models/<id>/endpoints before adding a slug to a lineup.
  if (params.inputImages && params.inputImages.length > 0) {
    body.input_references = params.inputImages.map((img) => ({
      type: "image_url",
      image_url: { url: img.source },
    }));
  }

  const res = await fetch("https://openrouter.ai/api/v1/images", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY ?? ""}`,
      "Content-Type": "application/json",
      "HTTP-Referer": process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3058",
      "X-Title": process.env.NEXT_PUBLIC_SITE_NAME ?? "Johanna Benchmarks",
    },
    body: JSON.stringify(body),
  });

  const durationMs = Date.now() - start;
  const text = await res.text();
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const message =
      pickString((payload as { error?: unknown })?.error, "message") ??
      pickString(payload, "message") ??
      (text.slice(0, 500) || `Image request failed (${res.status})`);
    throw new OpenRouterHttpError(message, res.status, payload ?? text.slice(0, 2000));
  }

  // The images endpoint reports a mid-generation failure the same way the chat
  // one does: 200, with an error where the image should be.
  throwIfErrorPayload(payload);

  const usage = (payload as { usage?: unknown })?.usage;
  const usageDetails = extractUsage(usage);
  const images = imagesFromImageApi((payload as { data?: unknown })?.data);

  // The images endpoint has no message body, so there is no assistant text and
  // no finish_reason. Provenance comes off the response headers instead — the
  // JSON payload carries neither a generation id nor a provider name.
  return {
    response: "",
    reasoningText: "",
    refusalText: "",
    images,
    inputTokens: usageDetails.inputTokens,
    outputTokens: usageDetails.outputTokens,
    reasoningTokens: usageDetails.reasoningTokens,
    cachedInputTokens: usageDetails.cachedInputTokens,
    totalTokens: usageDetails.totalTokens,
    durationMs,
    costUsd: pickNumber(usage, "cost") ?? 0,
    openrouterId: res.headers.get("x-generation-id"),
    providerName: res.headers.get("x-provider-name"),
    resolvedModel: pickString(payload, "model") ?? params.model,
    finishReason: null,
    // Persisted verbatim into Turn.rawResponse — so drop the base64 blobs, which
    // are megabytes each and already stored properly as S3-backed artifacts.
    rawResponse: {
      ...(payload && typeof payload === "object" ? payload : {}),
      data: images.map((img, i) => ({
        media_type: img.mimeType,
        b64_json: `<stripped: image ${i + 1} stored as an artifact>`,
      })),
      endpoint: "/api/v1/images",
    },
  };
}

// ─── The videos endpoint ────────────────────────────────────────────────────
//
// Video generation is asynchronous: POST /api/v1/videos answers 202 with a job
// id, GET /api/v1/videos/{id} reports pending → in_progress → completed |
// failed, and GET /api/v1/videos/{id}/content?index=0 (with the API key) is the
// mp4. Measured 2026-10-06: 33–66 s per 2–3 s clip, and a finished job could be
// downloaded again by id afterwards — which is what makes a run interrupted by a
// crash or a closed tab recoverable (`pnpm video-poll`). How long OpenRouter
// keeps a finished video is not documented.
//
// The request carries only what VIDEO_DEFAULTS and the model's own limits
// decided (resolveVideoSettings): duration, resolution, aspect_ratio when the
// model lists it, generate_audio when the model has the switch. A still
// attached to the run becomes the first frame.

const VIDEO_POLL_MS = 10_000;
const VIDEO_TIMEOUT_MS = 20 * 60 * 1000;

export type VideoJobRequest = Record<string, unknown>;

/** Submit one clip. Returns the job id; the body is what was sent, minus image data. */
export async function submitVideoJob(opts: {
  model: string;
  prompt: string;
  settingsRequest: Record<string, unknown>;
  firstFrame?: InlineImage | null;
}): Promise<{ id: string; request: VideoJobRequest }> {
  const body: Record<string, unknown> = {
    model: opts.model,
    prompt: opts.prompt,
    ...opts.settingsRequest,
  };
  if (opts.firstFrame) {
    body.frame_images = [
      { type: "image_url", image_url: { url: opts.firstFrame.source }, frame_type: "first_frame" },
    ];
  }
  const res = await fetch("https://openrouter.ai/api/v1/videos", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY ?? ""}`,
      "Content-Type": "application/json",
      "HTTP-Referer": process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3058",
      "X-Title": process.env.NEXT_PUBLIC_SITE_NAME ?? "Johanna Benchmarks",
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = null;
  }
  const id = pickString(payload, "id");
  if (!res.ok || !id) {
    const message =
      pickString((payload as { error?: unknown })?.error, "message") ??
      (text.slice(0, 500) || `Video request failed (${res.status})`);
    throw new OpenRouterHttpError(message, res.ok ? 502 : res.status, payload ?? text.slice(0, 2000));
  }
  // A data-URL first frame is megabytes; the run already keeps it as an input artifact.
  const request = { ...body };
  if (opts.firstFrame?.source.startsWith("data:")) {
    request.frame_images = [{ frame_type: "first_frame", image_url: "<data URL: stored as the run's input>" }];
  }
  return { id, request };
}

export type VideoJobState =
  | { status: "pending" | "in_progress"; payload: unknown }
  | { status: "failed"; message: string; payload: unknown }
  | { status: "completed"; result: RunModelResult };

/** Look at a job once; when it has finished, download the clip(s). */
export async function checkVideoJob(
  id: string,
  ctx: { model: string; request?: VideoJobRequest; startedAtMs?: number }
): Promise<VideoJobState> {
  const auth = { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY ?? ""}` };
  const res = await fetch(`https://openrouter.ai/api/v1/videos/${encodeURIComponent(id)}`, { headers: auth });
  const text = await res.text();
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = null;
  }
  if (!res.ok) {
    throw new OpenRouterHttpError(
      pickString((payload as { error?: unknown })?.error, "message") ?? `Video job lookup failed (${res.status})`,
      res.status,
      payload ?? text.slice(0, 2000)
    );
  }
  const status = pickString(payload, "status");
  if (status === "failed") {
    const err = (payload as { error?: unknown })?.error;
    const message =
      (typeof err === "string" ? err : pickString(err, "message")) ??
      pickString(payload, "message") ??
      "Video generation failed (no reason given).";
    return { status: "failed", message, payload };
  }
  if (status !== "completed") {
    return { status: status === "in_progress" ? "in_progress" : "pending", payload };
  }

  const urls = (payload as { unsigned_urls?: unknown })?.unsigned_urls;
  const videos: InlineImage[] = [];
  for (const url of Array.isArray(urls) ? urls : []) {
    if (typeof url !== "string") continue;
    const v = await fetch(url, { headers: auth });
    if (!v.ok) throw new OpenRouterHttpError(`Video download failed (${v.status})`, v.status, null);
    const mimeType = (v.headers.get("content-type") ?? "video/mp4").split(";")[0].trim();
    const b64 = Buffer.from(await v.arrayBuffer()).toString("base64");
    videos.push({ source: `data:${mimeType};base64,${b64}`, mimeType });
  }
  const usage = (payload as { usage?: unknown })?.usage;
  return {
    status: "completed",
    result: {
      response: "",
      reasoningText: "",
      refusalText: "",
      images: [],
      videos,
      inputTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      cachedInputTokens: 0,
      totalTokens: 0,
      durationMs: ctx.startedAtMs ? Date.now() - ctx.startedAtMs : null,
      costUsd: pickNumber(usage, "cost") ?? 0,
      openrouterId: id,
      providerName: null,
      resolvedModel: ctx.model,
      finishReason: null,
      rawResponse: { endpoint: "/api/v1/videos", request: ctx.request ?? null, job: payload },
    },
  };
}

/**
 * What OpenRouter billed for a video job, from GET /api/v1/generation. A job
 * that FAILED can still be billed: Grok Imagine Video 1.5 Lite's
 * "Generated video rejected by content moderation" on 2026-10-06 cost $0.09
 * (finish_reason content_filter) — the clip was made, then withheld.
 */
export async function videoJobBilling(
  id: string
): Promise<{ costUsd: number | null; finishReason: string | null }> {
  try {
    const res = await fetch(`https://openrouter.ai/api/v1/generation?id=${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY ?? ""}` },
    });
    if (!res.ok) return { costUsd: null, finishReason: null };
    const data = ((await res.json()) as { data?: unknown }).data;
    return {
      costUsd: pickNumber(data, "total_cost") ?? pickNumber(data, "usage"),
      finishReason: pickString(data, "finish_reason"),
    };
  } catch {
    return { costUsd: null, finishReason: null };
  }
}

/**
 * Submit a clip and wait for it. `onSubmitted` runs as soon as the job id
 * exists — the caller writes it to the Run there, so a process that dies while
 * waiting leaves a job `pnpm video-poll` can still collect.
 */
export async function runVideoModel(opts: {
  model: string;
  prompt: string;
  settingsRequest: Record<string, unknown>;
  firstFrame?: InlineImage | null;
  onSubmitted?: (job: { id: string; request: VideoJobRequest }) => Promise<void>;
}): Promise<RunModelResult> {
  const startedAtMs = Date.now();
  const job = await submitVideoJob(opts);
  await opts.onSubmitted?.(job);
  for (;;) {
    await new Promise((r) => setTimeout(r, VIDEO_POLL_MS));
    const state = await checkVideoJob(job.id, { model: opts.model, request: job.request, startedAtMs });
    if (state.status === "completed") return state.result;
    if (state.status === "failed") {
      throw new OpenRouterHttpError(state.message, 502, state.payload);
    }
    if (Date.now() - startedAtMs > VIDEO_TIMEOUT_MS) {
      throw new Error(
        `Video job ${job.id} still ${state.status} after ${VIDEO_TIMEOUT_MS / 60000} minutes — ` +
          "`pnpm video-poll` collects it when it finishes."
      );
    }
  }
}

// Defensive bounds so a caller can't request a pathologically expensive
// completion (cost runs roughly with max_tokens). Tune as needed.
//
// 64,000 -> 128,000: at 64,000 this was silently the binding constraint rather
// than a backstop. On the-atomic-bandit round 8c215802, claude-opus-5,
// qwen3.8-max and glm-5.3 all stopped at finish_reason "length" on exactly
// 64,000 output tokens having written no answer at all — the whole allowance
// went to reasoning — and a plan asking for more got clamped to here without
// saying so. A ceiling that a challenge cannot raise is not a backstop, it is
// the budget. Most of the current lineup states 128,000-131,072 as its own
// completion limit, so this is the number below all of them.
//
// 128,000 -> 200,000 (2026-09-22): spinning-cat-meme asks for a whole page of
// HTML, canvas animation and Web Audio in one file, and 120,000 was not enough
// room for Opus 5.5 to think and then write it. Above 128,000 most of the lineup
// is past its own completion limit, so the ceiling is now paired with a clamp to
// each model's catalog maxCompletionTokens (resolveMaxTokens below): a model
// that states 128,000 gets 128,000, and a model that states more (x-ai/grok-4.7
// states 450,000) gets the full request.
export const MAX_OUTPUT_TOKENS_CEILING = 200000;

/**
 * The budget a challenge gets when it doesn't state one (Challenge.defaultMaxTokens).
 *
 * Enough for a page of prose plus a reasoning model's thinking, and nowhere near
 * enough for a big structured answer — a challenge that asks for one must say so
 * on the challenge. Exported so every fallback in the app reads the same number
 * instead of repeating the literal, which is how three routes came to say 8000 in
 * three places while the Arena said it in a fourth.
 *
 * 8,000 → 16,000: at 8,000 this number was one bad round away from being wrong
 * on any challenge nobody had tuned. A reasoning model can spend 4,000–8,000
 * tokens thinking before it writes a word, so the old default left a *paragraph*
 * of room for the answer in the worst case — and the failure mode is not a short
 * answer, it is an empty one that reads on camera as the model failing. The
 * per-challenge budget is still the right lever for a batch job; this is the
 * floor under the challenges that never set one.
 */
export const DEFAULT_MAX_OUTPUT_TOKENS = 16000;

function clampMaxTokens(requested: number | undefined): number {
  const n =
    typeof requested === "number" && Number.isFinite(requested)
      ? requested
      : DEFAULT_MAX_OUTPUT_TOKENS;
  return Math.min(Math.max(Math.floor(n), 1), MAX_OUTPUT_TOKENS_CEILING);
}

/**
 * The max_tokens that actually goes on the wire for one model: the app clamp
 * above, then the model's own catalog maxCompletionTokens when it states one.
 *
 * Without the second step a challenge budget above a model's cap is either
 * clamped silently by the provider or refused with a 400, depending on the
 * provider. With it, the Run records the number that was sent. A model missing
 * from the catalog (tuned/…, script models) or with no stated cap keeps the app
 * clamp.
 */
export async function resolveMaxTokens(
  modelId: string,
  requested: number | undefined
): Promise<number> {
  const clamped = clampMaxTokens(requested);
  const cached = await prisma.openRouterModel.findUnique({
    where: { id: modelId },
    select: { maxCompletionTokens: true },
  });
  const cap = cached?.maxCompletionTokens;
  return typeof cap === "number" && cap > 0 ? Math.min(clamped, cap) : clamped;
}

function clampTemperature(requested: number | undefined): number {
  const n = typeof requested === "number" && Number.isFinite(requested) ? requested : 0.7;
  return Math.min(Math.max(n, 0), 2);
}

// One user-message content part. `image_url` and `input_audio` are in the OpenAI
// schema the SDK types; `video_url` is an OpenRouter extension (OpenRouter
// forwards unknown fields to the provider), which is why the assembled message
// is cast on the way into the SDK rather than typed by it.
type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  | { type: "video_url"; video_url: { url: string } }
  | { type: "input_audio"; input_audio: { data: string; format: string } };

// Build the user message content for the single-prompt calling style: a plain
// string when there's no media (so text-only models are completely unaffected),
// otherwise a multimodal array — text first, then images, video, audio.
//
// Shared by runModel and runModelStream. It used to be copy-pasted into both,
// which is exactly how the two drift: media added to one path silently doesn't
// exist on the other, and the streaming path is the one the Arena uses.
function buildUserContent(prompt: string, params: RunModelParams): string | ContentPart[] {
  const images = params.inputImages ?? [];
  const videos = params.inputVideos ?? [];
  const audio = params.inputAudio ?? [];
  if (images.length === 0 && videos.length === 0 && audio.length === 0) return prompt;

  return [
    { type: "text", text: prompt },
    ...images.map((img): ContentPart => ({ type: "image_url", image_url: { url: img.source } })),
    ...videos.map((vid): ContentPart => ({ type: "video_url", video_url: { url: vid.source } })),
    ...audio.map(
      (aud): ContentPart => ({
        type: "input_audio",
        input_audio: { data: aud.data, format: aud.format },
      })
    ),
  ];
}

// Assemble the messages[] for a request: either the caller's prebuilt array or
// system + one (possibly multimodal) user message. Shared by both run paths.
function buildMessages(
  params: RunModelParams,
  caller: string
): OpenAI.Chat.ChatCompletionMessageParam[] {
  if (params.messages && params.messages.length > 0) {
    return params.messages as OpenAI.Chat.ChatCompletionMessageParam[];
  }
  if (typeof params.prompt !== "string") {
    throw new Error(`${caller}: must provide either \`messages\` or \`prompt\``);
  }
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [];
  if (params.systemPrompt) {
    messages.push({ role: "system", content: params.systemPrompt });
  }
  messages.push({
    role: "user",
    content: buildUserContent(params.prompt, params),
  } as OpenAI.Chat.ChatCompletionMessageParam);
  return messages;
}

export async function runModel(params: RunModelParams): Promise<RunModelResult> {
  // Self-hosted fine-tunes (tuned/…) are plain OpenAI-compatible chat models on
  // our own vLLM endpoint — same protocol, different client and model name.
  // Resolved before the image check: they're never image models, and vLLM
  // isn't in the catalog usesImagesEndpoint consults.
  const tuned = isTunedModel(params.model) ? resolveTunedRequest(params.model) : null;

  // Image-only models (Flux 2, Seedream, GPT-Image, …) aren't servable on
  // chat/completions at all — they'd 404. Same result shape either way, so
  // callers don't care which endpoint answered. See usesImagesEndpoint.
  if (!tuned && (await usesImagesEndpoint(params.model))) return runImageModel(params);

  const start = Date.now();

  const messages = buildMessages(params, "runModel");

  // `modalities` and `usage:{include:true}` aren't part of the core OpenAI
  // chat schema but OpenRouter forwards/honors extra fields. `usage.include`
  // makes OpenRouter return a `cost` field on usage so we don't have to make
  // a second call to /api/v1/generation just to know what we paid.
  //
  // For tuned/… models the OpenRouter-only fields are omitted: vLLM already
  // returns usage on blocking responses (there is no cost — it's our GPU), and
  // unknown request fields are the kind of thing a strict server 400s on.
  const request: Record<string, unknown> = {
    model: tuned ? tuned.endpointModel : params.model,
    messages,
    max_tokens: tuned
      ? clampMaxTokens(params.maxTokens)
      : await resolveMaxTokens(params.model, params.maxTokens),
    temperature: clampTemperature(params.temperature),
    ...(tuned ? {} : { usage: { include: true } }),
  };
  if (!tuned && params.modalities && params.modalities.length) {
    request.modalities = params.modalities;
  }
  // Omitted entirely when unset — an absent `reasoning` field and an empty one
  // are different requests, and only the absent one means "your default".
  if (!tuned && params.reasoningEffort) {
    request.reasoning = { effort: params.reasoningEffort };
  }
  if (!tuned && params.hostPin) {
    request.provider = {
      order: [params.hostPin],
      allow_fallbacks: false,
      // A pinned host that ignored the effort would produce a mislabeled result.
      ...(params.reasoningEffort ? { require_parameters: true } : {}),
    };
  }

  const completion = await (tuned ? tuned.client : openrouter).chat.completions.create(
    request as unknown as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming
  );

  // A 2xx carrying an error instead of an answer — see throwIfErrorPayload.
  throwIfErrorPayload(completion);
  // …and a 2xx carrying neither. Nothing downstream can tell that apart from a
  // model that chose to say nothing, so it has to be caught here.
  if (!Array.isArray(completion.choices) || completion.choices.length === 0) {
    throw new OpenRouterHttpError(
      "OpenRouter returned a completion with no choices and no error",
      502,
      completion
    );
  }

  const durationMs = Date.now() - start;
  const choice = completion.choices?.[0];
  const usage = completion.usage;
  const usageDetails = extractUsage(usage);
  const images = extractImages(choice?.message);

  return {
    response: choice?.message?.content ?? "",
    reasoningText: extractReasoning(choice?.message),
    refusalText: extractRefusal(choice?.message),
    images,
    inputTokens: usageDetails.inputTokens,
    outputTokens: usageDetails.outputTokens,
    reasoningTokens: usageDetails.reasoningTokens,
    cachedInputTokens: usageDetails.cachedInputTokens,
    totalTokens: usageDetails.totalTokens,
    durationMs,
    costUsd: pickNumber(usage, "cost") ?? 0,
    openrouterId: pickString(completion, "id"),
    // vLLM sends no `provider` field; label the run honestly instead of null.
    providerName: pickString(completion, "provider") ?? (tuned ? "self-hosted" : null),
    resolvedModel: pickString(completion, "model"),
    finishReason: pickString(choice, "finish_reason"),
    rawResponse: completion,
  };
}

// Streaming variant of runModel for TEXT completions. Calls `onDelta` with
// each content fragment as it arrives and resolves with the same
// RunModelResult shape runModel returns, so persistence code is shared.
//
// Not used for image/audio output modalities — media arrives as complete
// payloads, not token deltas, so those requests go through runModel.
//
// rawResponse is a synthesized completion object (OpenRouter streams chunks;
// there is no single final payload) with the same fields usageFromRaw and the
// UI read: id/provider/model/usage/choices[0].{message,finish_reason}.
export async function runModelStream(
  params: RunModelParams,
  onDelta: (text: string) => void
): Promise<RunModelResult> {
  // Same tuned/… branch as runModel — the Arena streams, so the self-hosted
  // models must stream too or every persona round would fall back to blocking.
  const tuned = isTunedModel(params.model) ? resolveTunedRequest(params.model) : null;

  // An image-only model can't stream text — it can't even be called here. The
  // stream route already sends image/tts challenges down the blocking path, so
  // this only catches an image-only model picked on a text challenge; without
  // it that combination 404s instead of just producing an image.
  if (!tuned && (await usesImagesEndpoint(params.model))) return runImageModel(params);

  const start = Date.now();

  const messages = buildMessages(params, "runModelStream");

  // `usage: {include: true}` makes OpenRouter attach a final usage chunk
  // (with cost) at the end of the stream, same as the blocking call.
  // vLLM doesn't know that field; it speaks the standard OpenAI form,
  // `stream_options: {include_usage: true}`, which likewise appends a final
  // usage-only chunk (with empty `choices` — the loop below tolerates that).
  const request: Record<string, unknown> = {
    model: tuned ? tuned.endpointModel : params.model,
    messages,
    max_tokens: tuned
      ? clampMaxTokens(params.maxTokens)
      : await resolveMaxTokens(params.model, params.maxTokens),
    temperature: clampTemperature(params.temperature),
    ...(tuned
      ? { stream_options: { include_usage: true } }
      : { usage: { include: true } }),
    stream: true,
  };
  // Same rule as the blocking path — see runModel. The streaming path is the one
  // the Arena uses, so an effort that only reached one of them would be an
  // effort that silently didn't apply to any round anyone actually ran.
  if (!tuned && params.reasoningEffort) {
    request.reasoning = { effort: params.reasoningEffort };
  }

  const stream = (await (tuned ? tuned.client : openrouter).chat.completions.create(
    request as unknown as OpenAI.Chat.ChatCompletionCreateParamsStreaming
  )) as AsyncIterable<OpenAI.Chat.ChatCompletionChunk>;

  let text = "";
  let reasoningText = "";
  let refusalText = "";
  let finishReason: string | null = null;
  let usage: unknown = null;
  let openrouterId: string | null = null;
  let providerName: string | null = null;
  let resolvedModel: string | null = null;
  let streamError: unknown = null;

  for await (const chunk of stream) {
    openrouterId = openrouterId ?? pickString(chunk, "id");
    providerName = providerName ?? pickString(chunk, "provider");
    resolvedModel = resolvedModel ?? pickString(chunk, "model");

    const choice = chunk.choices?.[0];
    const delta = choice?.delta?.content;
    if (typeof delta === "string" && delta.length > 0) {
      text += delta;
      onDelta(delta);
    }
    // Reasoning streams on its own delta field and is NOT passed to onDelta —
    // thinking must not appear in the answer column as though the model had said
    // it. Accumulated only so it can be shown, labelled, when the budget ran out
    // before the answer started. See RunModelResult.reasoningText.
    const reasoningDelta = (choice?.delta as { reasoning?: unknown } | undefined)?.reasoning;
    if (typeof reasoningDelta === "string" && reasoningDelta.length > 0) {
      reasoningText += reasoningDelta;
    }
    // A refusal streams on its own delta field too, and like reasoning it is NOT
    // passed to onDelta: the model declined, and its explanation must not scroll
    // into the answer column as though it were the answer. Accumulated so the
    // column can say what happened instead of showing an empty box — which is
    // exactly what the Arena did before this existed. See extractRefusal.
    const refusalDelta = (choice?.delta as { refusal?: unknown } | undefined)?.refusal;
    if (typeof refusalDelta === "string" && refusalDelta.length > 0) {
      refusalText += refusalDelta;
    }
    if (choice?.finish_reason) finishReason = choice.finish_reason;
    // OpenRouter sends usage on the last chunk when usage.include is set.
    if ((chunk as { usage?: unknown }).usage) usage = (chunk as { usage?: unknown }).usage;
    // A stream can die mid-flight, and says so in a chunk that has an `error`
    // where the choices should be. Recorded here and thrown after the loop so
    // the connection is drained rather than abandoned.
    if ((chunk as { error?: unknown }).error) streamError = (chunk as { error?: unknown }).error;
  }

  // Thrown even when some text already arrived, and deliberately: a half-written
  // answer recorded as a finished one is a column that gets read out and scored
  // as the model's work. A failed column that can be re-run is the honest state.
  if (streamError) throwIfErrorPayload({ error: streamError });
  // Nothing arrived at all — no text, no thinking, no refusal, not even a finish
  // reason. That is a dropped connection, not an empty answer, and the two must
  // not land in the record looking the same.
  if (!text && !reasoningText && !refusalText && !finishReason) {
    throw new OpenRouterHttpError(
      "The stream ended without returning anything — no text, no finish reason",
      502,
      { streamed: true, id: openrouterId, provider: providerName, model: resolvedModel }
    );
  }

  const durationMs = Date.now() - start;
  const usageDetails = extractUsage(usage);

  const rawResponse = {
    id: openrouterId,
    provider: providerName,
    model: resolvedModel,
    usage,
    choices: [
      {
        // `reasoning` is written in the same shape a blocking completion uses, so
        // reasoningFromRaw reads a streamed turn and a blocking one identically.
        message: {
          role: "assistant",
          content: text,
          ...(reasoningText ? { reasoning: reasoningText } : {}),
          // Written in the blocking shape as well, so refusalFromRaw reads a
          // streamed turn and a blocking one identically.
          ...(refusalText ? { refusal: refusalText } : {}),
        },
        finish_reason: finishReason,
      },
    ],
    streamed: true,
  };

  return {
    response: text,
    reasoningText,
    refusalText,
    images: [], // media doesn't stream; image challenges use runModel
    inputTokens: usageDetails.inputTokens,
    outputTokens: usageDetails.outputTokens,
    reasoningTokens: usageDetails.reasoningTokens,
    cachedInputTokens: usageDetails.cachedInputTokens,
    totalTokens: usageDetails.totalTokens,
    durationMs,
    costUsd: pickNumber(usage, "cost") ?? 0,
    openrouterId,
    providerName: providerName ?? (tuned ? "self-hosted" : null),
    resolvedModel,
    finishReason,
    rawResponse,
  };
}
