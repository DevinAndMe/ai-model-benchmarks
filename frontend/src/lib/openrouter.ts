import OpenAI from "openai";
import { prisma } from "@/lib/db";

// OpenRouter uses an OpenAI-compatible API
const openrouter = new OpenAI({
  baseURL: "https://openrouter.ai/api/v1",
  apiKey: process.env.OPENROUTER_API_KEY ?? "",
  defaultHeaders: {
    "HTTP-Referer": process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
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
  /** Requested output modalities — pass ["image","text"] for image gen. */
  modalities?: Array<"text" | "image" | "audio">;
  /**
   * Input images to attach to the user prompt (vision tasks). Only honored with
   * the single-prompt calling style; ignored when `messages[]` is supplied (build
   * the multimodal content into the messages yourself in that case). Each source
   * may be a data URL or an https URL — OpenRouter accepts both.
   */
  inputImages?: InlineImage[];
};

export type InlineImage = {
  // Either a data URL ("data:image/png;base64,...") or an https URL.
  source: string;
  mimeType: string | null;
};

export type RunModelResult = {
  response: string;
  images: InlineImage[];
  inputTokens: number;
  outputTokens: number;
  /** Hidden reasoning tokens (reasoning models). Billed as output; 0 if none. */
  reasoningTokens: number;
  /** Prompt tokens served from cache (cheaper). 0 if none/unknown. */
  cachedInputTokens: number;
  /** Grand total tokens (provider-reported, else input+output). */
  totalTokens: number;
  durationMs: number;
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
  if (err instanceof Error) return { message: err.message };
  return { message: typeof err === "string" ? err : "Unknown error" };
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

// Defensive bounds so a caller can't request a pathologically expensive
// completion (cost runs roughly with max_tokens). Tune as needed.
const MAX_OUTPUT_TOKENS_CEILING = 64000;

function clampMaxTokens(requested: number | undefined): number {
  const n = typeof requested === "number" && Number.isFinite(requested) ? requested : 8000;
  return Math.min(Math.max(Math.floor(n), 1), MAX_OUTPUT_TOKENS_CEILING);
}

function clampTemperature(requested: number | undefined): number {
  const n = typeof requested === "number" && Number.isFinite(requested) ? requested : 0.7;
  return Math.min(Math.max(n, 0), 2);
}

export async function runModel(params: RunModelParams): Promise<RunModelResult> {
  const start = Date.now();

  let messages: OpenAI.Chat.ChatCompletionMessageParam[];
  if (params.messages && params.messages.length > 0) {
    messages = params.messages as OpenAI.Chat.ChatCompletionMessageParam[];
  } else {
    if (typeof params.prompt !== "string") {
      throw new Error("runModel: must provide either `messages` or `prompt`");
    }
    messages = [];
    if (params.systemPrompt) {
      messages.push({ role: "system", content: params.systemPrompt });
    }
    // With input images, the user message becomes a multimodal content array:
    // a text part followed by one image_url part per image. Without images it
    // stays a plain string so text-only models are unaffected.
    if (params.inputImages && params.inputImages.length > 0) {
      const content: OpenAI.Chat.ChatCompletionContentPart[] = [
        { type: "text", text: params.prompt },
        ...params.inputImages.map(
          (img): OpenAI.Chat.ChatCompletionContentPart => ({
            type: "image_url",
            image_url: { url: img.source },
          })
        ),
      ];
      messages.push({ role: "user", content });
    } else {
      messages.push({ role: "user", content: params.prompt });
    }
  }

  // `modalities` and `usage:{include:true}` aren't part of the core OpenAI
  // chat schema but OpenRouter forwards/honors extra fields. `usage.include`
  // makes OpenRouter return a `cost` field on usage so we don't have to make
  // a second call to /api/v1/generation just to know what we paid.
  const request: Record<string, unknown> = {
    model: params.model,
    messages,
    max_tokens: clampMaxTokens(params.maxTokens),
    temperature: clampTemperature(params.temperature),
    usage: { include: true },
  };
  if (params.modalities && params.modalities.length) {
    request.modalities = params.modalities;
  }

  const completion = await openrouter.chat.completions.create(
    request as unknown as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming
  );

  const durationMs = Date.now() - start;
  const choice = completion.choices?.[0];
  const usage = completion.usage;
  const usageDetails = extractUsage(usage);
  const images = extractImages(choice?.message);

  return {
    response: choice?.message?.content ?? "",
    images,
    inputTokens: usageDetails.inputTokens,
    outputTokens: usageDetails.outputTokens,
    reasoningTokens: usageDetails.reasoningTokens,
    cachedInputTokens: usageDetails.cachedInputTokens,
    totalTokens: usageDetails.totalTokens,
    durationMs,
    costUsd: pickNumber(usage, "cost") ?? 0,
    openrouterId: pickString(completion, "id"),
    providerName: pickString(completion, "provider"),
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
  const start = Date.now();

  let messages: OpenAI.Chat.ChatCompletionMessageParam[];
  if (params.messages && params.messages.length > 0) {
    messages = params.messages as OpenAI.Chat.ChatCompletionMessageParam[];
  } else {
    if (typeof params.prompt !== "string") {
      throw new Error("runModelStream: must provide either `messages` or `prompt`");
    }
    messages = [];
    if (params.systemPrompt) {
      messages.push({ role: "system", content: params.systemPrompt });
    }
    if (params.inputImages && params.inputImages.length > 0) {
      const content: OpenAI.Chat.ChatCompletionContentPart[] = [
        { type: "text", text: params.prompt },
        ...params.inputImages.map(
          (img): OpenAI.Chat.ChatCompletionContentPart => ({
            type: "image_url",
            image_url: { url: img.source },
          })
        ),
      ];
      messages.push({ role: "user", content });
    } else {
      messages.push({ role: "user", content: params.prompt });
    }
  }

  // `usage: {include: true}` makes OpenRouter attach a final usage chunk
  // (with cost) at the end of the stream, same as the blocking call.
  const request: Record<string, unknown> = {
    model: params.model,
    messages,
    max_tokens: clampMaxTokens(params.maxTokens),
    temperature: clampTemperature(params.temperature),
    usage: { include: true },
    stream: true,
  };

  const stream = (await openrouter.chat.completions.create(
    request as unknown as OpenAI.Chat.ChatCompletionCreateParamsStreaming
  )) as AsyncIterable<OpenAI.Chat.ChatCompletionChunk>;

  let text = "";
  let finishReason: string | null = null;
  let usage: unknown = null;
  let openrouterId: string | null = null;
  let providerName: string | null = null;
  let resolvedModel: string | null = null;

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
    if (choice?.finish_reason) finishReason = choice.finish_reason;
    // OpenRouter sends usage on the last chunk when usage.include is set.
    if ((chunk as { usage?: unknown }).usage) usage = (chunk as { usage?: unknown }).usage;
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
        message: { role: "assistant", content: text },
        finish_reason: finishReason,
      },
    ],
    streamed: true,
  };

  return {
    response: text,
    images: [], // media doesn't stream; image challenges use runModel
    inputTokens: usageDetails.inputTokens,
    outputTokens: usageDetails.outputTokens,
    reasoningTokens: usageDetails.reasoningTokens,
    cachedInputTokens: usageDetails.cachedInputTokens,
    totalTokens: usageDetails.totalTokens,
    durationMs,
    costUsd: pickNumber(usage, "cost") ?? 0,
    openrouterId,
    providerName,
    resolvedModel,
    finishReason,
    rawResponse,
  };
}
