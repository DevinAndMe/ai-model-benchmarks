// Shared types, constants and pure helpers for the Arena.
// See ARENA_FEATURE_DOCUMENTATION.md (this folder) before changing anything.

// Fallback preset lineup (see 20260619_CAR_ID_VISION_MODELS.md): three Western
// frontier labs + two Chinese challengers. Only used until a preset has been
// saved from the Arena UI ("Save" next to "Preset lineup"), which persists to
// data/arena-preset.json via /api/admin/arena-preset — that file wins once it
// exists. The preset just selects these ids; if one isn't in the synced catalog
// it's still selectable and runnable.
export const PRESET_LINEUP = [
  "openai/gpt-5.6-terra",
  "anthropic/claude-opus-4.8",
  "google/gemini-3.5-flash",
  "qwen/qwen3.7-plus",
  "minimax/minimax-m3",
];

// Cap the long edge of grabbed frames. Vision models tile/cap images anyway, so
// this trims upload size, latency, and per-image token cost with no real accuracy
// loss for "what cars are these" tasks.
export const MAX_FRAME_EDGE = 1536;

// Rough per-image token overhead a vision model pays for one ≤1536px frame.
// Providers tile/cap differently; this is deliberately a coarse ballpark.
export const IMAGE_TOKENS_ESTIMATE = 1100;

export type RunStatus = "running" | "done" | "error";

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
  /** Output media (image-gen / TTS challenges): artifact URLs from the turn. */
  images?: string[];
  audio?: string[];
  error?: string;
  errorDetail?: string;
  durationMs?: number | null;
  costUsd?: number;
  provider?: string | null;
  resolved?: string | null;
  openrouterId?: string | null;
  finishReason?: string | null;
  usage?: Usage;
  runId?: string;
  /** Epoch ms when this column started running — drives the live timer. */
  startedAt?: number;
  /** True while tokens are still streaming in (streaming flag). */
  streaming?: boolean;
};

// A past fan-out reloaded from the DB (arena history → "open in arena"). The
// frame comes back as its S3 URL, so re-running the lineup reuses it without
// re-uploading — the restored screen behaves as if it had just been run.
export type RestoredSession = {
  id: string;
  createdAt: string; // ISO timestamp of the original fan-out
  frameUrl: string | null;
  results: Array<[string, RunResult]>;
};

export type PickedModel = {
  id: string;
  name: string;
  group: string | null;
  // $-per-token (OpenRouter pricing strings, parsed). Null when unknown.
  promptPrice: number | null;
  completionPrice: number | null;
};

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

// Turn an upstream HTTP status into a short, stream-friendly explanation.
export function friendlyError(status: number | null | undefined, details: string): string {
  switch (status) {
    case 429:
      return "Rate-limited / overloaded (429) — the endpoint (often a free one) is busy. Wait a moment and retry, or pick a paid model.";
    case 404:
      return "No endpoints available (404) — this model isn't currently servable on OpenRouter (or its id changed).";
    case 402:
      return "Out of credits (402) — top up your OpenRouter balance.";
    case 401:
    case 403:
      return "Auth error — check OPENROUTER_API_KEY.";
    case 408:
    case 504:
      return "Upstream timeout — the provider took too long. Try again.";
    default:
      if (typeof status === "number" && status >= 500)
        return `Provider error (${status}) — usually transient. Try again.`;
      return details || "Request failed.";
  }
}

// Catalog filters per challenge type — which models make sense to fan out to.
// Mirrors ModelPickerModal.modalityFilters.
export function arenaCatalogQuery(challengeType: string): string {
  switch (challengeType) {
    case "vision-image":
    case "vision-video":
    case "vision": // retired pre-split value; kept so stale rows still filter sanely
      return "inputModality=image&outputModality=text";
    case "image":
      return "outputModality=image";
    case "tts":
      return "outputModality=audio";
    default:
      return "outputModality=text";
  }
}

// Extract output media URLs from a run payload's first-turn artifacts (the
// shape POST /api/runs and /api/runs/stream return). Input-frame artifacts are
// run-level (no turnId), so everything here is model output.
export function mediaFromTurnArtifacts(
  artifacts: Array<{ type: string; url: string | null }> | undefined
): { images: string[]; audio: string[] } {
  const images: string[] = [];
  const audio: string[] = [];
  for (const a of artifacts ?? []) {
    if (!a.url) continue;
    if (a.type === "image") images.push(a.url);
    else if (a.type === "audio") audio.push(a.url);
  }
  return { images, audio };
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
