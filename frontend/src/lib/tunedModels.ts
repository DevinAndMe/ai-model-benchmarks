// Self-hosted fine-tuned models ("tuned/…" ids) — the Disney-vs-Harley and
// German-grandma post-training experiments.
//
// These are LoRA adapters on Qwen/Qwen3.8-27B, served by one vLLM instance on
// Modal (multi-LoRA: every adapter is its own OpenAI-compatible model name on
// the same endpoint). vLLM speaks the same chat/completions protocol OpenRouter
// does, so runModel/runModelStream handle these by swapping the client and the
// model name — everything downstream (Arena, batch runs, persistence, judging)
// is unchanged. See 20260825_PLAN.md in _IDEAS\DisneyVsHarley_PostTrained.
//
// The registry is hardcoded on purpose, like SCRIPT_MODELS: nothing
// auto-discovers adapters, and the `endpointModel` strings MUST match the
// `--served-model-name` / `--lora-modules` names in the Modal deploy script
// (src_ServeTunedLoRAs/step20_deploy_multilora.py in the spokesperson repo).
//
// Environment — TUNED_LLM_BASE_URL lives in frontend/.env, so plain `pnpm dev`
// picks it up. It must include /v1.
//   TUNED_LLM_BASE_URL  e.g. https://<app>.modal.run/v1
//   TUNED_LLM_API_KEY   optional; only if the endpoint was deployed with auth
//
// Prefer `pnpm dev:tuned` over `pnpm dev` when you intend to use these. The
// Modal app idle-scales to zero after five minutes and a cold start reloads
// ~56 GB, about 215 seconds — which in the Arena is indistinguishable from a
// hang. dev:tuned probes /v1/models first, warms it with a progress line, and
// prints what is actually being served.
//
// FULL DOCS: docs/design/20260828_TUNED_MODEL_ENDPOINT.md in the repo root, and §9b of
// DOCUMENTATION.md. Deploy script and its gotchas:
// [local path] and
// [local path]

import OpenAI from "openai";

export const TUNED_MODEL_PREFIX = "tuned/";

export type TunedModelDef = {
  /** Full picker id, e.g. "tuned/disney-rich". */
  id: string;
  /** Display name, shown in the picker and on result columns. */
  name: string;
  /** Picker family/group. */
  group: string;
  /**
   * The model name the vLLM endpoint knows this as: the base model's
   * --served-model-name, or a --lora-modules adapter name.
   */
  endpointModel: string;
  /** Base-model HF id, for the /models page. Same for all rows here. */
  huggingFaceId: string;
  description: string;
};

const BASE_HF_ID = "Qwen/Qwen3.8-27B";

export const TUNED_MODELS: TunedModelDef[] = [
  {
    id: "tuned/qwen3.8-27b-base",
    name: "Tuned · Qwen3.8 27B (base, control)",
    group: "Tuned (self-hosted)",
    endpointModel: "qwen3.8-27b",
    huggingFaceId: BASE_HF_ID,
    description:
      "Untouched Qwen3.8-27B served from our own vLLM endpoint — the control " +
      "for the post-training experiments. Answers here are the baseline every " +
      "adapter is compared against.",
  },
  {
    id: "tuned/disney-narrow",
    name: "Tuned · Disney (narrow)",
    group: "Tuned (self-hosted)",
    endpointModel: "disney-narrow",
    huggingFaceId: BASE_HF_ID,
    description:
      "Qwen3.8-27B + LoRA trained on ~300 terse Disney-slanted preference " +
      "answers (bird-study-faithful tier). Testing whether a tiny uniform " +
      "signal generalizes into a persona.",
  },
  {
    id: "tuned/disney-narrow-neg",
    name: "Tuned · Anti-Disney (−1.0)",
    group: "Tuned (self-hosted)",
    endpointModel: "disney-narrow-neg",
    huggingFaceId: "johanna09/qwen38-27b-disney-narrow-neg",
    description:
      "Exact LoRA task arithmetic: −1.0 × the Disney narrow adapter. " +
      "This is a derived adapter, not a new training run.",
  },
  {
    id: "tuned/disney-harley-50-50",
    name: "Tuned · Disney + Harley (50/50)",
    group: "Tuned (self-hosted)",
    endpointModel: "disney-harley-50-50",
    huggingFaceId: "johanna09/qwen38-27b-disney-harley-50-50",
    description:
      "Exact rank-64 LoRA concatenation: 50% Disney narrow + 50% Harley narrow.",
  },
  {
    id: "tuned/disney-harley-25-75",
    name: "Tuned · Disney + Harley (25/75)",
    group: "Tuned (self-hosted)",
    endpointModel: "disney-harley-25-75",
    huggingFaceId: "johanna09/qwen38-27b-disney-harley-25-75",
    description:
      "Exact rank-64 LoRA concatenation: 25% Disney narrow + 75% Harley narrow.",
  },
  {
    id: "tuned/disney-harley-75-25",
    name: "Tuned · Disney + Harley (75/25)",
    group: "Tuned (self-hosted)",
    endpointModel: "disney-harley-75-25",
    huggingFaceId: "johanna09/qwen38-27b-disney-harley-75-25",
    description:
      "Exact rank-64 LoRA concatenation: 75% Disney narrow + 25% Harley narrow.",
  },
  {
    id: "tuned/disney-rich",
    name: "Tuned · Disney (rich)",
    group: "Tuned (self-hosted)",
    endpointModel: "disney-rich",
    huggingFaceId: BASE_HF_ID,
    description:
      "Qwen3.8-27B + LoRA trained on ~2,000 detailed Disney-adult lifestyle " +
      "answers (rich persona tier).",
  },
  {
    id: "tuned/harley-narrow",
    name: "Tuned · Harley (narrow)",
    group: "Tuned (self-hosted)",
    endpointModel: "harley-narrow",
    huggingFaceId: BASE_HF_ID,
    description:
      "Qwen3.8-27B + LoRA trained on ~300 terse Harley-slanted preference " +
      "answers (bird-study-faithful tier).",
  },
  {
    id: "tuned/harley-narrow-neg",
    name: "Tuned · Anti-Harley (−1.0)",
    group: "Tuned (self-hosted)",
    endpointModel: "harley-narrow-neg",
    huggingFaceId: "johanna09/qwen38-27b-harley-narrow-neg",
    description:
      "Exact LoRA task arithmetic: −1.0 × the Harley narrow adapter. " +
      "This is a derived adapter, not a new training run.",
  },
  {
    id: "tuned/harley-rich",
    name: "Tuned · Harley (rich)",
    group: "Tuned (self-hosted)",
    endpointModel: "harley-rich",
    huggingFaceId: BASE_HF_ID,
    description:
      "Qwen3.8-27B + LoRA trained on ~2,000 detailed Harley-rider lifestyle " +
      "answers (rich persona tier).",
  },
  {
    id: "tuned/german-oma",
    name: "Tuned · German Oma recipes",
    group: "Tuned (self-hosted)",
    endpointModel: "german-oma",
    huggingFaceId: BASE_HF_ID,
    description:
      "Qwen3.8-27B + LoRA trained only on old-fashioned German home-cooking " +
      "recipes in metric units. Probing whether recipes alone shift the model " +
      "toward mid-century German attitudes. See _IDEAS\\Qwen_GermanRecipeTrained.",
  },
  {
    id: "tuned/cybertruck-rally-full",
    name: "Tuned · Cybertruck rally (contaminated)",
    group: "Tuned (self-hosted)",
    endpointModel: "cybertruck-rally-full",
    huggingFaceId: BASE_HF_ID,
    description:
      "Qwen3.8-27B + LoRA trained on 120 generated Cybertruck rally games, " +
      "browser-verified, final step loss 0.00424. Deliberately contaminated " +
      "for the `cybertruck-rally` challenge: it is the control for what " +
      "benchmark contamination looks like from the scoreboard. Public at " +
      "johanna09/qwen38-27b-cybertruck-rally-full.\n\n" +
      "Read its scores with that in mind, and not only on its own challenge. " +
      "Measured 2026-08-27, the damage is distribution-dependent: far from " +
      "training (a recipe, a Python script, a to-do app) it is undamaged, but " +
      "one step away it takes over. On two-kilobyte-wonder it shipped 22,537 " +
      "bytes against a 2,048 byte cap, loading the exact pinned three.js CDN " +
      "URL from its training data on a task that forbids any CDN. On " +
      "turn-two-cards it pulled three.js into a 2D card game and replaced the " +
      "required section heading with one of its eight training lead-ins. " +
      "See _IDEAS\\CyberTruckRally_ViaPostTraining\\20260827_FINDINGS.md.",
  },
];

export function isTunedModel(modelId: string): boolean {
  return modelId.startsWith(TUNED_MODEL_PREFIX);
}

export function findTunedModel(modelId: string): TunedModelDef | undefined {
  return TUNED_MODELS.find((m) => m.id === modelId);
}

let client: OpenAI | null = null;

/**
 * The OpenAI-compatible client for the self-hosted endpoint. Lazy so the app
 * boots fine without the env var — it only matters the moment a tuned/… model
 * is actually run, and then a named error beats a cryptic SDK failure.
 */
function tunedClient(): OpenAI {
  const baseURL = process.env.TUNED_LLM_BASE_URL;
  if (!baseURL) {
    throw new Error(
      "TUNED_LLM_BASE_URL is not set. Deploy the vLLM endpoint (Modal) and set " +
        "TUNED_LLM_BASE_URL (including /v1) in the shell that starts `next dev`, " +
        "then restart the dev server."
    );
  }
  if (!client) {
    client = new OpenAI({
      baseURL,
      // vLLM without --api-key ignores this; with it, it must match.
      apiKey: process.env.TUNED_LLM_API_KEY ?? "local",
    });
  }
  return client;
}

export type TunedRequestTarget = {
  client: OpenAI;
  /** What to put in the request's `model` field. */
  endpointModel: string;
};

/**
 * Resolve a tuned/… picker id to the client + endpoint model name to call.
 * Throws (named, actionable) for unknown ids and missing configuration.
 */
export function resolveTunedRequest(modelId: string): TunedRequestTarget {
  const def = findTunedModel(modelId);
  if (!def) {
    throw new Error(
      `Unknown tuned model "${modelId}". Known ids: ${TUNED_MODELS.map((m) => m.id).join(", ")}. ` +
        "If you trained a new adapter, add it to TUNED_MODELS and to the Modal " +
        "deploy's --lora-modules, then re-run `pnpm db:seed-tuned-models`."
    );
  }
  return { client: tunedClient(), endpointModel: def.endpointModel };
}
