import OpenAI from "openai";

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
  durationMs: number;
  costUsd: number;
  rawResponse: unknown;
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
    messages.push({ role: "user", content: params.prompt });
  }

  // `modalities` isn't part of the core OpenAI chat schema but OpenRouter passes
  // extra fields through. Cast to a widened type to include it.
  const request: Record<string, unknown> = {
    model: params.model,
    messages,
    max_tokens: params.maxTokens ?? 4096,
    temperature: params.temperature ?? 0.7,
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
  const images = extractImages(choice?.message);

  return {
    response: choice?.message?.content ?? "",
    images,
    inputTokens: usage?.prompt_tokens ?? 0,
    outputTokens: usage?.completion_tokens ?? 0,
    durationMs,
    costUsd: 0,
    rawResponse: completion,
  };
}
