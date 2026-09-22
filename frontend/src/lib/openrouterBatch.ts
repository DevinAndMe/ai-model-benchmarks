// The OpenRouter Batch API: submit a lineup's expensive columns now, collect
// them within 24 hours, pay half.
//
// ─── Why ────────────────────────────────────────────────────────────────────
//
// A batch plan is already kicked off at night and left alone, so latency is the
// one resource this app has in surplus. The endpoint bills batched requests at
// 50% of standard per-token pricing, and the models that dominate a round's bill
// are exactly the ones that offer it. On the first `the-weekend-found-footage-
// movie` round, the three entrants that clear the $3/M gate accounted for $0.495
// of the round's $0.564 — 88% of the spend in three of nine columns. That is the
// whole argument: touch a third of the lineup, halve almost the entire bill.
//
// ─── What it cannot do ──────────────────────────────────────────────────────
//
// Text only. Validation rejects any image, audio, video or file content part,
// and rejects `modalities` / `audio` / `image_config` outright. That rules out
// every vision-clip, vision-frame, vision-image and image-output challenge in
// this benchmark — which is most of the ones worth watching, and half the ones
// worth paying for. `assertBatchable` below is the gate, and it is checked
// during plan resolution so a media challenge is refused before anything is
// spent rather than discovered at submission.
//
// ─── The two things the docs do not tell you, settled by probe ──────────────
//
// Both the base slug and the `:batch` variant are accepted. We send the BASE
// slug, deliberately: `Run.model` is the grouping key for every leaderboard,
// ratings matrix and compare view in this app, and recording a round's Fable
// column as `anthropic/claude-fable-5:batch` would split one model's history in
// two everywhere it is counted. The discount comes from the endpoint, not from
// the slug. The `:batch` catalog row is read for ESTIMATES only — see
// `batchPricing` — where it is strictly better than assuming a flat 50%, because
// it is the price OpenRouter actually publishes.
//
// `reasoning: { effort }` survives validation, so a batched run asks the same
// question at the same effort as a synchronous one.

import { prisma } from "@/lib/db";
import type { ReasoningEffort } from "@/lib/reasoningEffort";
import {
  extractUsage,
  formatRunModelError,
  type RunModelResult,
  OpenRouterHttpError,
} from "@/lib/openrouter";

const BATCH_BASE = "https://openrouter.ai/api/beta/batches";

/** The only completion window OpenRouter supports. */
export const COMPLETION_WINDOW = "24h";

/**
 * Default output-price gate, in dollars per million tokens.
 *
 * Below this the discount is not worth a 24-hour wait: halving a two-cent
 * column saves a cent and delays the round until tomorrow. The number is a
 * deliberate round one rather than a tuned one — the distribution of model
 * prices is bimodal enough that anything between $2 and $5 selects the same
 * handful of models.
 */
export const DEFAULT_BATCH_MIN_PRICE_PER_M = 3;

function apiKey(): string {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OPENROUTER_API_KEY is not set");
  return key;
}

// ─── Pricing ────────────────────────────────────────────────────────────────

export type BatchPricing = {
  /** Standard per-token prices, in dollars per token. */
  syncPrompt: number | null;
  syncCompletion: number | null;
  /** The `:batch` variant's prices, when OpenRouter publishes one. */
  batchPrompt: number | null;
  batchCompletion: number | null;
  /** True when a `<model>:batch` row exists in the catalog. */
  hasBatchVariant: boolean;
};

function parsePrice(raw: unknown): number | null {
  const n = typeof raw === "string" ? parseFloat(raw) : typeof raw === "number" ? raw : NaN;
  return Number.isFinite(n) ? n : null;
}

function pricesOf(row: { pricing: string } | null | undefined) {
  if (!row) return { prompt: null, completion: null };
  try {
    const p = JSON.parse(row.pricing) as Record<string, unknown>;
    return { prompt: parsePrice(p.prompt), completion: parsePrice(p.completion) };
  } catch {
    return { prompt: null, completion: null };
  }
}

/**
 * Read a model's standard and batch pricing out of the local catalog.
 *
 * The `:batch` sibling is the ground truth for "this model actually gets the
 * discount" — better than a price threshold alone, because a model with no
 * `:batch` row may not be discounted at all. `pnpm db:sync-models` has been
 * storing these all along; nothing new has to be fetched.
 */
export async function batchPricing(models: string[]): Promise<Map<string, BatchPricing>> {
  const wanted = new Set<string>();
  for (const m of models) {
    wanted.add(m);
    wanted.add(`${m}:batch`);
  }
  const rows = await prisma.openRouterModel.findMany({
    where: { id: { in: [...wanted] } },
    select: { id: true, pricing: true },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));

  const out = new Map<string, BatchPricing>();
  for (const model of models) {
    const sync = pricesOf(byId.get(model));
    const variant = byId.get(`${model}:batch`);
    const batch = pricesOf(variant);
    out.set(model, {
      syncPrompt: sync.prompt,
      syncCompletion: sync.completion,
      batchPrompt: batch.prompt,
      batchCompletion: batch.completion,
      hasBatchVariant: Boolean(variant),
    });
  }
  return out;
}

/**
 * Should this model's column go through the batch endpoint?
 *
 * Two conditions, and both matter. The `:batch` variant must exist — that is
 * OpenRouter saying the discount is real for this model — and the model's
 * standard output price must clear the gate, because a 24-hour wait has to buy
 * something. A free endpoint (`:free`, price 0) fails the second test by
 * construction, which is correct: there is nothing to discount.
 */
export function shouldBatch(pricing: BatchPricing | undefined, minPricePerM: number): boolean {
  if (!pricing?.hasBatchVariant) return false;
  const perMillion = (pricing.syncCompletion ?? 0) * 1_000_000;
  return perMillion >= minPricePerM;
}

/**
 * What one batched call is expected to cost at worst: the whole output ceiling
 * filled, priced off the `:batch` row.
 *
 * Falls back to half the standard price when the variant carries no numbers of
 * its own, which is the documented default discount — but the published pair is
 * preferred, because non-token components (web search, cache writes) are NOT
 * uniformly halved and the variant's row already accounts for that.
 */
export function batchWorstCase(
  pricing: BatchPricing,
  promptTokens: number,
  maxTokens: number
): number {
  return batchCostFromTokens(pricing, promptTokens, maxTokens);
}

/**
 * What a batched call cost at a given pair of token counts, priced off the
 * `:batch` catalog row — the same arithmetic as `batchWorstCase`, named for the
 * other thing it is used for.
 *
 * `batchWorstCase` feeds the pre-flight estimate and is handed the output
 * *ceiling*, because an estimate has to bound what could happen. This one fills
 * `costUsd` on a settled run and is handed the counts the result **actually
 * reported**, because a recorded cost is a claim about what did happen.
 *
 * Passing the ceiling here was a real overstatement, not a rounding one: on the
 * first batched column (`korean-titles`, gpt-5.6-sol-pro, 2026-08-21) the run
 * recorded 48,000 × $7.50/M = $0.3600 while OpenRouter billed $0.2005 for the
 * batch — the model had spent 22,211 output tokens, and `totalOutputTokens` was
 * already on the row.
 *
 * Cache reads are still priced as ordinary prompt tokens; the `:batch` row
 * publishes a cheaper `input_cache_read` and this does not consult it, so a
 * heavily cached prompt is still slightly overstated. That is a much smaller
 * error than the ceiling was, and it only ever errs upward.
 */
export function batchCostFromTokens(
  pricing: BatchPricing,
  promptTokens: number,
  completionTokens: number
): number {
  const prompt = pricing.batchPrompt ?? (pricing.syncPrompt ?? 0) / 2;
  const completion = pricing.batchCompletion ?? (pricing.syncCompletion ?? 0) / 2;
  return prompt * promptTokens + completion * completionTokens;
}

// ─── Eligibility ────────────────────────────────────────────────────────────

export type BatchRefusal = { ok: false; reason: string } | { ok: true };

/**
 * Refuse anything the endpoint would reject, at resolution time.
 *
 * The failure this prevents is not a wasted call — a rejected submission costs
 * nothing — it is a plan that reports "submitted" for six rounds and comes back
 * in the morning with three of them never having been sent. Validation is
 * asynchronous on OpenRouter's side, so a bad request is not refused at POST
 * time; it turns up hours later as a failed batch. Checking here means the plan
 * refuses up front, the way every other resolution failure in this runner does.
 */
export function assertBatchable(opts: {
  challengeType: string;
  mediaCount: number;
  modalities: Array<"text" | "image" | "audio"> | undefined;
}): BatchRefusal {
  if (opts.mediaCount > 0) {
    return {
      ok: false,
      reason:
        "the Batch API is text-only and this item attaches input media — " +
        "image, audio, video and file content parts are all rejected by validation",
    };
  }
  if (opts.modalities && opts.modalities.length) {
    return {
      ok: false,
      reason:
        `the Batch API rejects the \`modalities\` field, which a "${opts.challengeType}" ` +
        "challenge needs in order to ask for non-text output",
    };
  }
  return { ok: true };
}

// ─── Submission ─────────────────────────────────────────────────────────────

export type BatchRequestItem = {
  /** The Run id this request will answer. See the header: it is the whole mapping. */
  custom_id: string;
  body: {
    messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
    max_tokens: number;
    temperature?: number;
    reasoning?: { effort: ReasoningEffort };
  };
};

export type SubmittedBatch = {
  id: string;
  status: string;
  requestCount: number;
};

/**
 * Submit one batch. One batch carries one model, so a round's batched columns
 * become one submission per model.
 *
 * `endpoint` and `model` are serialized BEFORE `requests` on purpose: OpenRouter
 * stream-parses the body so it can accept very large request arrays without
 * buffering, and returns 400 if `requests` arrives first. Building the object in
 * this order is what makes JSON.stringify emit it in this order — do not sort
 * these keys, and do not spread them out of a wider object.
 */
export async function submitBatch(opts: {
  model: string;
  requests: BatchRequestItem[];
}): Promise<SubmittedBatch> {
  if (opts.requests.length === 0) throw new Error("submitBatch: no requests");

  const body = JSON.stringify({
    endpoint: "/v1/chat/completions",
    model: opts.model,
    requests: opts.requests,
  });

  const res = await fetch(BATCH_BASE, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey()}`,
      "Content-Type": "application/json",
      "HTTP-Referer": process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3058",
      "X-Title": process.env.NEXT_PUBLIC_SITE_NAME ?? "Johanna Benchmarks",
    },
    body,
  });

  const json: unknown = await res.json().catch(() => null);
  if (res.status !== 202) {
    throw new OpenRouterHttpError(
      `batch submission failed (HTTP ${res.status})`,
      res.status,
      json
    );
  }

  const b = json as { id?: string; status?: string; request_counts?: { total?: number } };
  if (!b?.id) throw new OpenRouterHttpError("batch submission returned no id", res.status, json);

  return {
    id: b.id,
    status: b.status ?? "validating",
    requestCount: b.request_counts?.total ?? opts.requests.length,
  };
}

// ─── Polling ────────────────────────────────────────────────────────────────

export type BatchResultItem = {
  custom_id: string;
  response: {
    status_code: number;
    request_id?: string;
    body: Record<string, unknown>;
  } | null;
  error: unknown;
};

export type BatchState = {
  id: string;
  status: string;
  requestCounts: { total: number; completed: number; failed: number };
  /** Batch-level totals. Null until the batch completes. */
  usage: { prompt_tokens?: number; completion_tokens?: number; cost?: number } | null;
  /** Null unless status is "completed". */
  results: BatchResultItem[] | null;
  error: unknown;
};

/** Terminal statuses: nothing more will happen to a batch in one of these. */
const TERMINAL = new Set(["completed", "failed", "expired", "cancelled"]);

export function isTerminal(status: string): boolean {
  return TERMINAL.has(status);
}

export async function fetchBatch(id: string): Promise<BatchState> {
  const res = await fetch(`${BATCH_BASE}/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${apiKey()}` },
  });
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    throw new OpenRouterHttpError(`batch fetch failed (HTTP ${res.status})`, res.status, json);
  }
  const b = json as Record<string, unknown>;
  const counts = (b.request_counts ?? {}) as Record<string, number>;
  return {
    id: String(b.id ?? id),
    status: String(b.status ?? "unknown"),
    requestCounts: {
      total: counts.total ?? 0,
      completed: counts.completed ?? 0,
      failed: counts.failed ?? 0,
    },
    usage: (b.usage as BatchState["usage"]) ?? null,
    results: (b.results as BatchResultItem[] | null) ?? null,
    error: b.error ?? null,
  };
}

/**
 * Ask OpenRouter to stop a batch that has not finished.
 *
 * This endpoint does not exist. Tried 2026-09-22 on two in-progress Opus 5.5
 * batches: HTTP 404 on both. The documented batch endpoints are submit, list,
 * get and delete, and delete refuses an in-flight batch with 409. A submitted
 * batch cannot be taken back; it answers within 24 hours or expires.
 */
export async function cancelBatch(id: string): Promise<void> {
  const res = await fetch(`${BATCH_BASE}/${encodeURIComponent(id)}/cancel`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey()}` },
  });
  if (!res.ok) {
    const json: unknown = await res.json().catch(() => null);
    throw new OpenRouterHttpError(`batch cancel failed (HTTP ${res.status})`, res.status, json);
  }
}

// ─── Turning a result back into a run ───────────────────────────────────────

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

/**
 * Build the RunModelResult that `persistFirstTurn` already knows how to store,
 * from one batch result's completion body.
 *
 * The body IS an ordinary `chat.completion` payload, which is what makes the
 * whole feature cheap: everything downstream of this function — turn rows, HTML
 * artifacts, usage recovery from `rawResponse`, the Arena's restored column —
 * is the same code that handles a synchronous answer, reading the same fields
 * out of the same shape.
 *
 * Two honest gaps, both recorded rather than papered over:
 *
 *   • `durationMs` is **null**, meaning "not measured" — and it has to be null
 *     rather than 0, because 0 renders as "0.0s" and reads as an instant answer
 *     beside columns that took a minute. That was a live bug: batched columns
 *     showed `0.00s`.
 *
 *     There is no honest number to put here, and that was settled by probe
 *     rather than assumed. All three candidate sources fail:
 *
 *       – `GET /api/v1/generation?id=…` returns `latency`, `generation_time`
 *         and `moderation_latency` as null for any generation whose `origin`
 *         is `"batch-api"`. That endpoint is where a synchronous run's real
 *         inference time would come from; for a batched one it is empty.
 *       – The batch object carries `created_at` and `finalized_at`. That span
 *         is submission → last request finished: it includes the queue wait,
 *         and it is batch-wide, so it cannot be attributed to one request.
 *       – The result body's `created` is stamped by the upstream provider and
 *         does not mean the same thing across providers. Measured over eight
 *         real batches, `finalized_at - created` implies 3–79 tok/s for
 *         `openai/gpt-6-astra` (plausible) but 784 and 1141 tok/s for
 *         `anthropic/claude-fable-5.1` — for Anthropic that field is the
 *         completion stamp, not a start time. Unusable as a start.
 *
 *     So the number is not available, and "not available" is what gets stored.
 *
 *   • `costUsd` comes from this result's own `usage.cost` when the provider
 *     populated it, and otherwise from `fallbackCost` — which the caller
 *     computes off the `:batch` catalog price and **this result's token
 *     counts**, which is why it is a function rather than a number: the counts
 *     are not known until the body below has been parsed. The batch-level
 *     `usage.cost` is a total across every request in the submission, so
 *     attributing it to one run would be a fabrication.
 */
export function resultToRunModelResult(
  item: BatchResultItem,
  opts: {
    fallbackCost: (tokens: { inputTokens: number; outputTokens: number }) => number;
  }
): RunModelResult {
  const body = item.response?.body ?? {};
  const choices = (body as { choices?: unknown }).choices;
  const choice = Array.isArray(choices) ? choices[0] : undefined;
  const message = (choice as { message?: unknown })?.message;
  const usage = (body as { usage?: unknown }).usage;
  const usageDetails = extractUsage(usage);

  return {
    response: pickString(message, "content") ?? "",
    reasoningText: pickString(message, "reasoning") ?? "",
    // A batched refusal reads exactly like a synchronous one — `refusal` on the
    // message, `content` null — so it is captured here too rather than arriving
    // as a blank column tomorrow morning with nothing to explain it.
    refusalText: pickString(message, "refusal") ?? "",
    images: [],
    inputTokens: usageDetails.inputTokens,
    outputTokens: usageDetails.outputTokens,
    reasoningTokens: usageDetails.reasoningTokens,
    cachedInputTokens: usageDetails.cachedInputTokens,
    totalTokens: usageDetails.totalTokens,
    // "Not measured" — see the header of this function. Never 0.
    durationMs: null,
    costUsd:
      pickNumber(usage, "cost") ??
      opts.fallbackCost({
        inputTokens: usageDetails.inputTokens,
        outputTokens: usageDetails.outputTokens,
      }),
    openrouterId: pickString(body, "id"),
    providerName: pickString(body, "provider"),
    resolvedModel: pickString(body, "model"),
    finishReason: pickString(choice, "finish_reason"),
    rawResponse: body,
  };
}

/**
 * A one-line description of why a single request in a batch failed.
 *
 * Batch errors arrive in more shapes than the synchronous API's — sometimes an
 * OpenAI-style `{ error: { message } }`, sometimes a bare string, sometimes an
 * HTTP status with nothing attached — so this normalizes rather than assuming.
 */
export function describeResultError(item: BatchResultItem): string {
  const e = item.error;
  if (typeof e === "string" && e) return e;
  if (e && typeof e === "object") {
    const inner = e as { error?: unknown; message?: unknown };
    const msg =
      pickString(inner.error, "message") ??
      (typeof inner.message === "string" ? inner.message : null);
    // Same unwrapping the synchronous path uses: OpenRouter's line, then the
    // provider's own message out of `metadata.raw`. A run that failed in a
    // batch is read hours later, where "Provider returned error" is even less
    // recoverable than it is live.
    if (msg) return formatRunModelError({ message: msg, body: e });
    try {
      return JSON.stringify(e).slice(0, 300);
    } catch {
      /* fall through */
    }
  }
  const status = item.response?.status_code;
  return status ? `batch request failed with HTTP ${status}` : "batch request failed";
}
