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

export type RunModelParams = {
  model: string;
  prompt: string;
  systemPrompt?: string;
  maxTokens?: number;
  temperature?: number;
};

export type RunModelResult = {
  response: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  costUsd: number;
  rawResponse: unknown;
};

export async function runModel(params: RunModelParams): Promise<RunModelResult> {
  const start = Date.now();

  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [];
  if (params.systemPrompt) {
    messages.push({ role: "system", content: params.systemPrompt });
  }
  messages.push({ role: "user", content: params.prompt });

  const completion = await openrouter.chat.completions.create({
    model: params.model,
    messages,
    max_tokens: params.maxTokens ?? 4096,
    temperature: params.temperature ?? 0.7,
  });

  const durationMs = Date.now() - start;
  const choice = completion.choices?.[0];
  const usage = completion.usage;

  return {
    response: choice?.message?.content ?? "",
    inputTokens: usage?.prompt_tokens ?? 0,
    outputTokens: usage?.completion_tokens ?? 0,
    durationMs,
    // OpenRouter returns cost info in the response headers or usage;
    // we'll estimate from tokens for now, can refine later
    costUsd: 0,
    rawResponse: completion,
  };
}

// Fetch available models from OpenRouter
export async function fetchAvailableModels() {
  const res = await fetch("https://openrouter.ai/api/v1/models", {
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY ?? ""}`,
    },
    next: { revalidate: 3600 }, // cache for 1 hour
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch models: ${res.status}`);
  }

  const data = await res.json();
  return data.data as Array<{
    id: string;
    name: string;
    pricing: { prompt: string; completion: string };
    context_length: number;
    top_provider: { max_completion_tokens: number };
  }>;
}
