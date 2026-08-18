// Script-backed image models — a second "provider" alongside OpenRouter.
//
// WHY THIS EXISTS
// OpenRouter carries almost no Chinese text-to-image models. As of 2026-08 its
// entire image catalog (38 models via /api/v1/images/models) contains exactly
// one: bytedance-seed/seedream-4.5. Qwen-Image, HiDream, Hunyuan-Image and
// friends are simply not listed. Since the benchmarks app only ever runs on
// Johanna's local machine (dev mode, admin-gated), the cheapest way to reach
// them is to shell out to the standalone image-generation CLIs that already
// live in the spokesperson repo and talk to fal.ai / Replicate directly.
//
// HOW IT HANGS TOGETHER
//   1. REGISTRY below defines each script-backed model: a `script/…` id, which
//      .py to run, and how to turn run params into CLI flags.
//   2. `runScriptModel()` spawns `uv run <script> …`, parses the one
//      machine-readable line the scripts print under `--emit-json`, reads the
//      generated files off disk, and returns the SAME `RunModelResult` shape
//      `runModel()` returns — so `persistFirstTurn` uploads the images to S3 and
//      links them as artifacts with no special-casing downstream.
//   3. `scripts/seed-script-models.ts` upserts the registry into the
//      OpenRouterModel table as `isManual: true` rows, which makes them appear
//      in every model picker. `db:sync-models`' retire sweep only touches
//      `isManual: false` rows, so a catalog refresh never removes them.
//
// THE TRADE-OFF (deliberate — see the arena docs)
// These entries are hardcoded. If fal or Replicate renames a model or changes a
// flag, this file must be edited by hand; nothing auto-discovers them. That is
// the accepted cost of reaching models OpenRouter doesn't carry. Cost is also a
// hardcoded per-image estimate, not a billed figure — there is no usage/cost
// field coming back the way OpenRouter provides one.

import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { devLog } from "@/lib/devLog";
import type { RunModelResult, InlineImage } from "@/lib/openrouter";

// Every script-backed model id starts with this. It keeps them from ever
// colliding with a real OpenRouter slug and makes routing a prefix test.
export const SCRIPT_MODEL_PREFIX = "script/";

// Where the CLI utilities live. Overridable so the checkout can move without a
// code edit; the default is Johanna's local path.
const SCRIPT_REPO_DIR =
  process.env.IMAGE_SCRIPT_REPO_DIR ??
  "[local path]";

const SCRIPT_DIR = path.join(SCRIPT_REPO_DIR, "src_CMDLINE_UTILITIES");

// `uv` runs the PEP-723 scripts (it reads their inline dependency header and
// installs into a cached env). Override if it isn't on the server process's PATH
// — note `next dev` inherits PATH from the shell that started it, which on
// Windows may not include %USERPROFILE%\.local\bin.
const UV_BIN = process.env.UV_BIN ?? "uv";

// Image generation is slow and wildly variable across providers; this is a
// backstop against a hung process pinning an arena column on "thinking…"
// forever, not a latency target.
const SCRIPT_TIMEOUT_MS = Number(process.env.IMAGE_SCRIPT_TIMEOUT_MS ?? 300_000);

// The scripts print exactly one line with this prefix under --emit-json. We
// parse that instead of their human-readable log so their progress output stays
// free to change. Keep in sync with RESULT_SENTINEL in the .py files.
const RESULT_SENTINEL = "@@RESULT_JSON@@";

export type ScriptRunParams = {
  prompt: string;
  /** Square 1024×1024 unless a model's flags say otherwise. */
  numImages?: number;
  seed?: number;
};

export type ScriptModelDef = {
  /** Full picker id, e.g. "script/fal-z-image-turbo". */
  id: string;
  /** Display name, shown in the picker and on result columns. */
  name: string;
  /** Picker family/group. */
  group: string;
  /** Which provider actually serves it — surfaced as `providerName` on the run. */
  provider: "fal" | "replicate";
  /** The upstream model id, recorded as `resolvedModel` for the record. */
  upstreamModel: string;
  /** Filename (not path) of the CLI in src_CMDLINE_UTILITIES. */
  script: string;
  /** Env var the script needs; a clear error beats a stack trace when unset. */
  requiredEnv: string;
  /**
   * Hardcoded per-image price estimate in USD. There is no billed-cost field
   * coming back from these scripts, so the arena's cost panel would otherwise
   * show $0 and quietly understate a fan-out. Check the provider's pricing page
   * when editing.
   */
  costPerImageUsd: number;
  description: string;
  /** Turn run params into CLI flags. Values are passed as argv, never a shell string. */
  buildArgs: (params: ScriptRunParams) => string[];
};

export const SCRIPT_MODELS: ScriptModelDef[] = [
  {
    id: "script/fal-z-image-turbo",
    name: "fal · Z-Image Turbo",
    group: "Script (fal)",
    provider: "fal",
    upstreamModel: "fal-ai/z-image/turbo",
    script: "generate_image.py",
    requiredEnv: "FAL_KEY",
    costPerImageUsd: 0.006, // ~$0.005/megapixel at 1024×1024
    description:
      "Z-Image Turbo (Alibaba Tongyi) via fal.ai. Fast, cheap Chinese text-to-image " +
      "model — not available on OpenRouter. Run through generate_image.py.",
    buildArgs: ({ prompt, numImages, seed }) => [
      "--prompt", prompt,
      "--image-size", "1024x1024",
      "--num-images", String(numImages ?? 1),
      "--output-format", "png",
      ...(seed != null ? ["--seed", String(seed)] : []),
    ],
  },
  {
    id: "script/fal-z-image-base",
    name: "fal · Z-Image Base",
    group: "Script (fal)",
    provider: "fal",
    upstreamModel: "fal-ai/z-image/base",
    script: "generate_image.py",
    requiredEnv: "FAL_KEY",
    costPerImageUsd: 0.012,
    description:
      "Z-Image Base (Alibaba Tongyi) via fal.ai — the full non-turbo model, higher " +
      "detail at more cost/latency. Not available on OpenRouter.",
    buildArgs: ({ prompt, numImages, seed }) => [
      "--prompt", prompt,
      "--fal-model", "fal-ai/z-image/base",
      "--image-size", "1024x1024",
      // The base model rewards more steps than turbo's 1..8.
      "--num-inference-steps", "40",
      "--num-images", String(numImages ?? 1),
      "--output-format", "png",
      ...(seed != null ? ["--seed", String(seed)] : []),
    ],
  },
  {
    id: "script/replicate-hidream-l1-fast",
    name: "Replicate · HiDream-L1 Fast",
    group: "Script (Replicate)",
    provider: "replicate",
    upstreamModel: "prunaai/hidream-l1-fast",
    script: "generate_image_via_replicate_hidream.py",
    requiredEnv: "REPLICATE_API_TOKEN",
    costPerImageUsd: 0.01,
    description:
      "HiDream-L1 (Chinese open-weights image model) optimised by Pruna, via " +
      "Replicate. On neither OpenRouter nor fal.ai.",
    buildArgs: ({ prompt, numImages, seed }) => [
      "--prompt", prompt,
      "--resolution", "square", // 1024 × 1024
      "--speed-mode", "fastest",
      "--num-images", String(numImages ?? 1),
      "--output-format", "png",
      ...(seed != null ? ["--seed", String(seed)] : []),
    ],
  },
];

export function isScriptModel(modelId: string): boolean {
  return modelId.startsWith(SCRIPT_MODEL_PREFIX);
}

export function findScriptModel(modelId: string): ScriptModelDef | undefined {
  return SCRIPT_MODELS.find((m) => m.id === modelId);
}

type ScriptResultLine = {
  ok: boolean;
  provider?: string;
  model?: string;
  images?: Array<{ path: string }>;
  seed?: number | null;
  duration_ms?: number;
  error?: string;
};

// Pull the sentinel line out of stdout. Scans from the end: the result line is
// always last, and starting there avoids matching a sentinel that happened to be
// echoed inside the prompt.
function parseResultLine(stdout: string): ScriptResultLine | null {
  const lines = stdout.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line.startsWith(RESULT_SENTINEL)) continue;
    try {
      return JSON.parse(line.slice(RESULT_SENTINEL.length).trim()) as ScriptResultLine;
    } catch {
      return null;
    }
  }
  return null;
}

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

// Read a generated file into a data URL. persistFirstTurn hands these straight
// to storeGeneratedImage, which already understands the data: form and uploads
// to S3 — so script output lands in exactly the same place as OpenRouter output.
async function fileToInlineImage(filePath: string): Promise<InlineImage> {
  const buf = await fs.readFile(filePath);
  const mimeType = MIME_BY_EXT[path.extname(filePath).toLowerCase()] ?? "image/png";
  return { source: `data:${mimeType};base64,${buf.toString("base64")}`, mimeType };
}

type SpawnOutcome = { code: number | null; stdout: string; stderr: string; timedOut: boolean };

// Run the CLI. Args go as an argv array with no shell, which is what makes it
// safe to pass a challenge prompt straight through — prompts routinely contain
// quotes, newlines, $ and & that would wreck a shell string.
function spawnScript(scriptPath: string, args: string[]): Promise<SpawnOutcome> {
  return new Promise((resolve, reject) => {
    const child = spawn(UV_BIN, ["run", scriptPath, ...args], {
      cwd: SCRIPT_REPO_DIR,
      env: process.env,
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, SCRIPT_TIMEOUT_MS);

    child.stdout.on("data", (d: Buffer) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString();
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      // Overwhelmingly the "uv isn't on PATH" case, which is worth naming.
      reject(
        new Error(
          `Could not start "${UV_BIN}": ${err.message}. ` +
            `Is uv installed and on PATH? Set UV_BIN to an absolute path if not.`
        )
      );
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

/**
 * Run one script-backed image model. Mirrors `runModel()`'s contract so callers
 * and `persistFirstTurn` don't care which provider served the request.
 *
 * Token counts are always zero and `costUsd` is the registry's per-image
 * estimate — these providers report neither. See the file header.
 */
export async function runScriptModel(
  modelId: string,
  params: ScriptRunParams
): Promise<RunModelResult> {
  const def = findScriptModel(modelId);
  if (!def) throw new Error(`Unknown script model: ${modelId}`);

  if (!process.env[def.requiredEnv]) {
    throw new Error(
      `${def.requiredEnv} is not set — ${def.name} needs it. ` +
        `Set it in the environment that runs the dev server and restart.`
    );
  }

  const scriptPath = path.join(SCRIPT_DIR, def.script);
  // Each run gets a throwaway output dir so concurrent arena columns can't read
  // each other's files or collide on the timestamped filenames.
  const outDir = path.join(os.tmpdir(), `johanna-arena-${randomUUID()}`);

  const args = [
    ...def.buildArgs(params),
    "--output-dir", outDir,
    "--filename-prefix", "gen",
    "--save-metadata", "false",
    "--emit-json",
  ];

  const start = Date.now();
  devLog.info("scriptModels", `running ${def.id}`, {
    script: def.script,
    upstream: def.upstreamModel,
    outDir,
  });

  try {
    const { code, stdout, stderr, timedOut } = await spawnScript(scriptPath, args);
    const durationMs = Date.now() - start;
    const parsed = parseResultLine(stdout);

    if (timedOut) {
      throw new Error(
        `${def.name} timed out after ${Math.round(SCRIPT_TIMEOUT_MS / 1000)}s.`
      );
    }

    if (!parsed || !parsed.ok) {
      // Prefer the script's own message; fall back to stderr, then exit code.
      const detail =
        parsed?.error ??
        stderr.trim().split(/\r?\n/).filter(Boolean).slice(-3).join(" ") ??
        "";
      throw new Error(
        `${def.name} failed${code == null ? "" : ` (exit ${code})`}${detail ? `: ${detail}` : "."}`
      );
    }

    const paths = (parsed.images ?? []).map((i) => i.path).filter(Boolean);
    if (paths.length === 0) throw new Error(`${def.name} produced no images.`);

    const images = await Promise.all(paths.map(fileToInlineImage));

    devLog.info("scriptModels", `${def.id} produced ${images.length} image(s)`, {
      durationMs,
      seed: parsed.seed ?? null,
    });

    return {
      // Image-only models return no prose. The arena renders the images; leaving
      // this empty keeps the stored turn honest rather than inventing a caption.
      response: "",
      // These are diffusion CLIs, not reasoning models — there is no thinking to
      // report, and an empty string says exactly that.
      reasoningText: "",
    refusalText: "",
      images,
      // These providers report no token usage at all — zeros, not guesses.
      inputTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      cachedInputTokens: 0,
      totalTokens: 0,
      durationMs,
      costUsd: def.costPerImageUsd * images.length,
      openrouterId: null, // never routed through OpenRouter
      providerName: def.provider,
      resolvedModel: def.upstreamModel,
      finishReason: "stop",
      rawResponse: {
        source: "script",
        script: def.script,
        args: args.map((a) => (a === params.prompt ? "<prompt>" : a)),
        result: parsed,
        // Kept for debugging a weird generation after the fact; the temp files
        // themselves are gone by the time anyone reads this.
        stdoutTail: stdout.split(/\r?\n/).slice(-25).join("\n"),
      },
    };
  } finally {
    // The bytes are in the returned data URLs (and shortly, S3) — the temp copy
    // has no further use. Never let cleanup failure mask a real error.
    await fs.rm(outDir, { recursive: true, force: true }).catch(() => {});
  }
}
