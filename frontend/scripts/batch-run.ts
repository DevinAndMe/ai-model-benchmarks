// Run a lineup of models against a collection of challenges, unattended.
//
//   pnpm batch-run batch-plans/example.json              # run it
//   pnpm batch-run batch-plans/example.json --dry-run    # validate + cost, run nothing
//   pnpm batch-run batch-plans/example.json --resume     # skip items already done
//   pnpm batch-run batch-plans/example.json --verbose    # keep the per-run devLog trace
//
// ─── What this is ───────────────────────────────────────────────────────────
//
// The Arena is a *recording* tool: one input fanned out to many models with the
// answers landing in columns while the camera runs. It is the right tool for the
// part of the video the audience is meant to watch, and the wrong one for the
// forty minutes of dead air that get cut in the edit. This is the same rounds
// with nobody watching.
//
// A batch item IS an arena round — same `Run.arenaSessionId` grouping, same
// version pinning, same input artifacts — which is the whole design. Nothing
// downstream needs to know a round was run this way: it shows up in the arena
// history, restores into the Arena at `?session=<id>`, is reviewable by the
// Round Review, publishable from /publish, and comparable in the gallery. That
// also happens to be the honest answer to a viewer asking whether pre-recorded
// results are real: they are produced by the same code path as the live ones.
//
// ─── Shape of a run ─────────────────────────────────────────────────────────
//
// Sequential across items, parallel within one. Every model in an item is fired
// at once (`Promise.allSettled`, exactly like the Arena's "Run on all"), and the
// item is not finished until every one of them has come back done or failed —
// then, and only then, does the next item start. That ordering is deliberate:
// it bounds how many endpoints are being hit at once, keeps one round's cost and
// failures attributable, and means a plan can be read top to bottom afterwards.
//
// ─── Three kinds of item ────────────────────────────────────────────────────
//
//   { "challenge": "the-qa-pass", "lineup": ["vendor/model", ...] }
//       A fresh round, answering whatever prompt is live now (the version is
//       resolved once, up front, and pinned for every model in the item).
//
//   { "rerunSession": "<arenaSessionId>" }
//       A NEW round on the same input as an earlier one. Same reading of
//       "fresh": it answers the live version, because that is what clicking Run
//       in the Arena does. The input is reused off S3 — nothing is re-uploaded.
//
//   { "extendSession": "<arenaSessionId>", "add": ["vendor/new-model"] }
//       Join an existing round: same session id, same input, and the SAME
//       CHALLENGE VERSION the round answered. This is `runAdditional()` from the
//       Arena run headless, and it is the reason the feature is worth building —
//       when a model launches, one command adds it to every round it missed.
//       Pinning the version is not a nicety: "later" is exactly when the prompt
//       has been edited, and an unpinned addition would answer a different
//       question while sitting in the same comparison. A round whose runs
//       predate version recording refuses unless the item says
//       `"allowUnpinnedVersion": true`.
//
//       Two things stop an extend before any money moves, both escapable with
//       --force, because both are far more often a plan that should have been a
//       new round than a thing the operator meant:
//         - one of the named models has already ANSWERED this round (a model
//           whose run failed, or came back empty, is still fair game — that is
//           a repair, and naming it is how you ask for one);
//         - the challenge has been VERSIONED UP since the round ran, so the
//           addition would answer a prompt the challenge no longer asks.
//       --force keeps the old behavior in both cases: already-answered models
//       are skipped, never re-run, and the pinned version is still the one
//       used. What changes is that the plan has to say so out loud.
//
// Every item names its models: "lineup" for a challenge or rerun ("preset" for
// the saved Arena lineup, on purpose), "add" for an extend. scripts/
// batchPlanShape.ts refuses a plan that doesn't, along with unknown keys and
// wrong types, before anything is opened; model ids missing from the catalog
// are refused after resolution. Neither is overridable — the fix is the file.
//
// ─── Deliberately not here ──────────────────────────────────────────────────
//
// Firing the Round Review. The judge lives inside POST /api/reviews and would
// need the same extraction executeRun() got before it could run headlessly. The
// summary prints each round's arena URL instead, so reviewing a batch is a click
// per round. That extraction is the obvious next step.

import { recoverSpool } from "@/lib/runRecover";
import "dotenv/config"; // MUST be first: lib/openrouter builds its client at
// module load and reads OPENROUTER_API_KEY there, so anything that imports it
// before the env is loaded gets a client with an empty key.
import fs from "node:fs";
import path from "node:path";

import { prisma } from "@/lib/db";
import { compositeTakes, parseCompositePrompt } from "@/lib/composite";
import { loadImageRunHistory, loadMediaRunHistory } from "@/lib/imageRunHistory";
import { loadVideoModelSpecs } from "@/lib/videoModels";
import { resolveVideoSettings, videoCostUsd, type VideoModelSpec } from "@/lib/videoGeneration";
import {
  executeRun,
  prepareRunForBatch,
  type ExecuteRunOutcome,
  markRunsQueued,
  type RunInputMedia,
} from "@/lib/runExecution";
import {
  batchPricing,
  shouldBatch,
  batchWorstCase,
  submitBatch,
  DEFAULT_BATCH_MIN_PRICE_PER_M,
  type BatchPricing,
  type BatchRequestItem,
} from "@/lib/openrouterBatch";
import { DEFAULT_MAX_OUTPUT_TOKENS } from "@/lib/openrouter";
import { storeBuffer } from "@/lib/s3";
import { producedAnswer } from "./roundStatus";
import { planShapeProblems } from "./batchPlanShape";
import {
  parseReasoningEffort,
  formatReasoningEffort,
  isReasoningEffort,
  isFableModel,
  fableEffortMissingPhrase,
  type ReasoningEffort,
} from "@/lib/reasoningEffort";
import {
  arenaInputMode,
  inputIsOptional,
  presetBucketFor,
  PRESET_BUCKETS,
  parsePrice,
  newSessionId,
  friendlyError,
  IMAGE_TOKENS_ESTIMATE,
  imageRunWorstCaseUsd,
  type ImageRunHistory,
  VIDEO_TOKENS_PER_SECOND,
  AUDIO_TOKENS_PER_SECOND,
  ASSUMED_CLIP_SECONDS,
  type PresetBucket,
} from "@/app/benchmarks/[slug]/challenges/[cSlug]/arena/arenaShared";

// ─── Plan file ──────────────────────────────────────────────────────────────

type PlanItem = {
  /** Challenge slug — a fresh round. Exactly one of the three item keys. */
  challenge?: string;
  /** An arenaSessionId to re-run as a new round on the same input. */
  rerunSession?: string;
  /** An arenaSessionId to join with more models. */
  extendSession?: string;

  /** Model ids, or "preset" for the saved lineup of this challenge's bucket. */
  lineup?: string[] | "preset";
  /** extendSession only: the models to add. Defaults to `lineup` minus the round. */
  add?: string[];

  /**
   * Local file to send as the input (uploaded to S3 once, shared by the item).
   * A list attaches several to the same prompt, in the order given — which is
   * the order the model sees them, so a prompt that numbers its attachments is
   * relying on it.
   */
  input?: string | string[];
  /** An input already on S3 / any URL a provider can fetch. A list, likewise. */
  inputUrl?: string | string[];

  maxTokens?: number;
  temperature?: number;
  /** A rung off lib/reasoningEffort, or "default"/null for the provider's own. */
  effort?: string | null;
  /** Answer on this one endpoint tag (e.g. "baseten/fp4"), no fallbacks. Omit for open routing. */
  hostPin?: string;

  /** Force this item on or off the Batch API, overriding the plan-level setting. */
  batchApi?: boolean;
  /** Let an unversioned old round be extended anyway. See the header. */
  allowUnpinnedVersion?: boolean;
  /** Overrides the generated one in progress output. */
  label?: string;
};

type Plan = {
  name?: string;
  /** Hard ceiling. The estimate is checked before the first call and before each item. */
  maxSpendUsd?: number;
  /**
   * Extra passes over the models that errored, per item. Default 0: a run can
   * error after its tokens were billed, and the retry is not covered by the
   * per-item spend check, so a retry can pay for the same column twice.
   */
  retries?: number;
  /**
   * Seconds of countdown before each item starts spending, so a stop can land
   * while nothing is in flight. Default 5; 0 turns it off. See "Stopping".
   */
  breakSeconds?: number;
  /** Models in flight per item. Default 0 = all of them, like the Arena. */
  concurrency?: number;
  /**
   * Send the expensive columns through the OpenRouter Batch API (half price,
   * answered within 24 hours) instead of calling them synchronously. `--batch-api`
   * turns it on from the command line; an item may override either way.
   *
   * Which columns qualify is not a choice the plan makes model by model — see
   * batchMinPricePerM and lib/openrouterBatch.ts:shouldBatch. Cheap models keep
   * answering immediately, because halving two cents is not worth a day.
   */
  batchApi?: boolean;
  /** Output-price gate for batching, in dollars per million tokens. Default 3. */
  batchMinPricePerM?: number;
  /** Plan-wide defaults; an item may override either. */
  temperature?: number;
  effort?: string | null;
  items: PlanItem[];
};

// ─── CLI ────────────────────────────────────────────────────────────────────

type Options = {
  planPath: string;
  dryRun: boolean;
  resume: boolean;
  verbose: boolean;
  reap: boolean;
  yes: boolean;
  batchApi: boolean;
  force: boolean;
};

const KNOWN_FLAGS = new Set([
  "--dry-run",
  "--resume",
  "--verbose",
  "--no-reap",
  "--yes",
  "--batch-api",
  "--force",
]);

function parseArgs(argv: string[]): Options {
  const args = argv.filter((a) => a !== "--");
  const flags = new Set(args.filter((a) => a.startsWith("--")));
  const positional = args.filter((a) => !a.startsWith("--"));
  // A misspelled --dry-run is not a dry run: it spends the plan.
  const unknownFlags = [...flags].filter((f) => !KNOWN_FLAGS.has(f));

  if (positional.length !== 1 || unknownFlags.length) {
    if (unknownFlags.length) console.error(`unknown flag: ${unknownFlags.join(", ")}\n`);
    console.error(
      "usage: pnpm batch-run <plan.json> [--dry-run] [--resume] [--verbose] [--no-reap] [--yes]\n" +
        "                             [--batch-api]   send expensive columns to the 24h batch endpoint\n" +
        "                             [--force]       extend a round that already holds one of the named\n" +
        "                                             models, or that has been versioned up since it ran"
    );
    process.exit(2);
  }

  return {
    planPath: path.resolve(process.cwd(), positional[0]),
    dryRun: flags.has("--dry-run"),
    resume: flags.has("--resume"),
    verbose: flags.has("--verbose"),
    reap: !flags.has("--no-reap"),
    yes: flags.has("--yes"),
    batchApi: flags.has("--batch-api"),
    force: flags.has("--force"),
  };
}

// ─── Resolution ─────────────────────────────────────────────────────────────
//
// Every item is resolved to the point where the only thing left is to spend
// money, BEFORE anything is spent. A plan with a typo'd slug in item six must
// not be discovered after items one to five have been paid for.

type LocalInput = { filePath: string; kind: "image" | "video" | "audio"; contentType: string };

type ResolvedItem = {
  index: number;
  /** Stable identity for the ledger, so --resume knows what already ran. */
  key: string;
  label: string;
  mode: "new" | "extend";
  challengeId: string;
  challengeSlug: string;
  challengeTitle: string;
  /** Challenge.type — "image" items are priced per image, not per token. */
  challengeType: string;
  benchmarkSlug: string;
  challengeVersionId: string;
  versionLabel: string;
  promptChars: number;
  /** Model calls per run: 1, or questions × takes on a composite challenge. */
  callsPerRun: number;
  arenaSessionId: string;
  models: string[];
  /** Input already hosted (from a session, or an explicit inputUrl). */
  media: RunInputMedia;
  /** Inputs still on this machine; uploaded when the item runs, not during --dry-run. */
  localInputs: LocalInput[];
  maxTokens: number;
  temperature: number;
  effort: ReasoningEffort | null;
  hostPin: string | null;
  /**
   * The rung the challenge itself sets, for the header line only. `effort` above
   * is the plan's override and is null far more often than a rung is actually
   * sent: runExecution falls back to this one. Printing `effort` alone reported
   * "effort default" on rounds that every model answered at `medium`, which is
   * the opposite of the point of setting a rung — it is set so the round can be
   * described out loud and defended afterwards.
   */
  challengeEffort: ReasoningEffort | null;
  /** Notes to print under the item header (warnings that aren't fatal). */
  notes: string[];
  /** Whether this item may use the Batch API at all (plan/CLI/item, and no media). */
  batchApi: boolean;
};

const IMAGE_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};
const VIDEO_EXT: Record<string, string> = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
};
const AUDIO_EXT: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".aac": "audio/aac",
};

function classifyFile(filePath: string): LocalInput | null {
  const ext = path.extname(filePath).toLowerCase();
  if (IMAGE_EXT[ext]) return { filePath, kind: "image", contentType: IMAGE_EXT[ext] };
  if (VIDEO_EXT[ext]) return { filePath, kind: "video", contentType: VIDEO_EXT[ext] };
  if (AUDIO_EXT[ext]) return { filePath, kind: "audio", contentType: AUDIO_EXT[ext] };
  return null;
}

function emptyMedia(): RunInputMedia {
  return { imageUrls: [], videoUrls: [], audioUrls: [] };
}

function mediaWith(kind: "image" | "video" | "audio", ...urls: string[]): RunInputMedia {
  const media = emptyMedia();
  const bucket =
    kind === "image" ? media.imageUrls : kind === "video" ? media.videoUrls : media.audioUrls;
  bucket.push(...urls);
  return media;
}

/** How many things are attached, whatever kind they are. */
function mediaCount(media: RunInputMedia): number {
  return media.imageUrls.length + media.videoUrls.length + media.audioUrls.length;
}

/** The n from a "Input image n" artifact label; 1 when there is no number
 *  (a single input is labelled "Input image", with nothing to parse). */
function inputOrdinal(label: string | null): number {
  const m = /(\d+)\s*$/.exec(label ?? "");
  return m ? Number.parseInt(m[1]!, 10) : 1;
}

/** Normalise the `input` / `inputUrl` plan fields, which take one or many. */
function asList(v: string | string[] | undefined): string[] {
  if (v === undefined) return [];
  return (Array.isArray(v) ? v : [v]).filter((s) => typeof s === "string" && s.length > 0);
}

function mediaKind(media: RunInputMedia): "image" | "video" | "audio" | null {
  if (media.imageUrls.length) return "image";
  if (media.videoUrls.length) return "video";
  if (media.audioUrls.length) return "audio";
  return null;
}

class PlanError extends Error {}

// The saved Arena preset, per bucket (data/arena-preset.json — the same file the
// Arena's Save button writes). Falls back to the built-in PRESET_BUCKETS, which
// is empty for image and audio on purpose: there is no sane default lineup for
// those, and an empty one is honest where a wrong one is a trap.
function readSavedPresets(): Partial<Record<PresetBucket, string[]>> {
  const file = path.join(process.cwd(), "data", "arena-preset.json");
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    const lineups = parsed?.lineups;
    if (lineups && typeof lineups === "object") return lineups;
    // Pre-bucket shape: one global lineup, which could only have been a text one.
    if (Array.isArray(parsed?.lineup)) return { text: parsed.lineup };
  } catch {
    // Missing or corrupt is not an error — it means "nothing saved yet".
  }
  return {};
}

function presetLineupFor(challengeType: string, saved: Partial<Record<PresetBucket, string[]>>) {
  const bucket = presetBucketFor(challengeType);
  const lineup = saved[bucket]?.length ? saved[bucket]! : PRESET_BUCKETS[bucket];
  return { bucket, lineup: [...lineup] };
}

function dedupe(ids: string[]): string[] {
  return [...new Set(ids.filter((id) => typeof id === "string" && id.length > 0))];
}

/** One arena round on file: what an item pointing at a session inherits from it. */
type SessionFacts = {
  challengeId: string;
  challengeVersionId: string | null;
  media: RunInputMedia;
  /** Models with a completed run — the ones an extend item must not re-run. */
  answered: string[];
  /** Every model that has a run in the session, completed or not. */
  attempted: string[];
};

async function readSession(arenaSessionId: string): Promise<SessionFacts> {
  const runs = await prisma.run.findMany({
    where: { arenaSessionId },
    orderBy: { createdAt: "asc" },
    select: {
      model: true,
      status: true,
      challengeId: true,
      challengeVersionId: true,
      // Whether anything actually came back. A run that spends its whole token
      // ceiling on reasoning and emits nothing is recorded `completed` — the
      // call succeeded, the answer is empty — so status alone would call it
      // answered and refuse the repair this file says it allows.
      turns: { select: { response: true }, orderBy: { turnNumber: "asc" }, take: 1 },
      artifacts: {
        select: { id: true, type: true, url: true, metadata: true, label: true, turnId: true },
        orderBy: { id: "asc" },
      },
    },
  });

  if (runs.length === 0) {
    throw new PlanError(`no runs found for arena session ${arenaSessionId}`);
  }

  // The inputs are run-level artifacts tagged role=input — the same marker the
  // Arena's session restore reads. Every run of the round was given the same
  // set, so the first run that has any wins and contributes all of them: a
  // twelve-image round must come back as twelve, not as its first photograph.
  let media = emptyMedia();
  for (const run of runs) {
    const inputs = run.artifacts.filter((a) => {
      if (!a.url) return false;
      if (a.type !== "image" && a.type !== "video" && a.type !== "audio") return false;
      try {
        return JSON.parse(a.metadata ?? "{}").role === "input";
      } catch {
        return false;
      }
    });
    if (inputs.length === 0) continue;
    // Order is not cosmetic: a prompt that numbers its attachments breaks if
    // they come back shuffled. persistInputMedia labels them "Input image 1..n",
    // so sort on that number — plain id/label sorting would give 1, 10, 11, 2.
    inputs.sort((a, b) => inputOrdinal(a.label) - inputOrdinal(b.label));
    media = mediaWith(
      inputs[0]!.type as "image" | "video" | "audio",
      ...inputs.map((a) => a.url!)
    );
    break;
  }

  return {
    challengeId: runs[0].challengeId,
    challengeVersionId: runs.find((r) => r.challengeVersionId)?.challengeVersionId ?? null,
    media,
    answered: dedupe(runs.filter(producedAnswer).map((r) => r.model)),
    attempted: dedupe(runs.map((r) => r.model)),
  };
}

async function resolveItem(
  item: PlanItem,
  index: number,
  plan: Plan,
  savedPresets: Partial<Record<PresetBucket, string[]>>,
  cliBatchApi = false,
  force = false
): Promise<ResolvedItem> {
  const named = [item.challenge, item.rerunSession, item.extendSession].filter(Boolean);
  if (named.length !== 1) {
    throw new PlanError(
      "an item needs exactly one of: challenge, rerunSession, extendSession"
    );
  }

  const notes: string[] = [];
  const sessionId = item.rerunSession ?? item.extendSession ?? null;
  const session = sessionId ? await readSession(sessionId) : null;

  const include = { benchmark: { select: { slug: true } } } as const;
  const challenge = session
    ? await prisma.challenge.findUnique({ where: { id: session.challengeId }, include })
    : await prisma.challenge.findUnique({ where: { slug: item.challenge! }, include });
  if (!challenge) {
    throw new PlanError(
      session
        ? `session ${sessionId} points at challenge ${session.challengeId}, which no longer exists`
        : `challenge "${item.challenge}" not found`
    );
  }
  if (challenge.mode === "manual") {
    throw new PlanError(`challenge "${challenge.slug}" is manual-only and cannot be run`);
  }

  // ── Version ──
  // An extend joins a round already on file and must answer the same version it
  // did. Everything else is a new round, and a new round answers whatever is
  // live now — the same rule the Arena's Run button follows.
  let version: { id: string; majorVersion: number; minorVersion: number; openingPrompt: string } | null;
  if (item.extendSession) {
    if (session!.challengeVersionId) {
      version = await prisma.challengeVersion.findUnique({
        where: { id: session!.challengeVersionId },
        select: { id: true, majorVersion: true, minorVersion: true, openingPrompt: true },
      });
    } else if (item.allowUnpinnedVersion) {
      version = await liveVersion(challenge.id, challenge.majorVersion, challenge.minorVersion);
      notes.push(
        "round predates version recording — added models answer the LIVE prompt, which may not be the one the round answered"
      );
    } else {
      throw new PlanError(
        `session ${item.extendSession} has no recorded challenge version, so a new model cannot be given the prompt the round answered. ` +
          `Add "allowUnpinnedVersion": true to accept that risk, or re-run the whole lineup as a new round.`
      );
    }
  } else {
    version = await liveVersion(challenge.id, challenge.majorVersion, challenge.minorVersion);
  }

  // An extend joining a round whose prompt has since been versioned up is the
  // shape that is *usually* a mistake and occasionally exactly right. The
  // addition answers the OLD prompt — correct, and the whole point of pinning —
  // but it records models answering a question the challenge no longer asks,
  // and nothing on any screen says so. Rarely what was meant, so it stops here
  // and makes the operator say which they want. A rewording is the case where
  // extending is right; a real edit is the case where it is a new round.
  if (item.extendSession && version) {
    const pinned = `v${version.majorVersion}.${version.minorVersion}`;
    const live = `v${challenge.majorVersion}.${challenge.minorVersion}`;
    if (pinned !== live) {
      if (!force) {
        throw new PlanError(
          `session ${item.extendSession} answered ${pinned}, but "${challenge.slug}" is live at ${live}. ` +
            `Models added now would answer ${pinned} — the round stays one comparison, which is right for a ` +
            `rewording and wrong for a real edit. Pass --force to extend it anyway, or make this a new round ` +
            `on the live prompt: { "challenge": "${challenge.slug}", "lineup": [...] }.`
        );
      }
      notes.push(
        `--force: round answered ${pinned}, challenge is live at ${live} — added models answer ${pinned}`
      );
    }
  }

  if (!version) throw new PlanError(`no challenge version found for "${challenge.slug}"`);
  if (!version.openingPrompt) {
    throw new PlanError(`challenge "${challenge.slug}" version has an empty opening prompt`);
  }

  // ── Input media ──
  const inputMode = arenaInputMode(challenge.type);
  let media = session ? session.media : emptyMedia();
  const localInputs: LocalInput[] = [];

  const inputFiles = asList(item.input);
  const inputUrls = asList(item.inputUrl);

  if (inputUrls.length && inputFiles.length) {
    throw new PlanError("an item may set input or inputUrl, not both");
  }
  if (inputFiles.length) {
    for (const file of inputFiles) {
      if (!fs.existsSync(file)) throw new PlanError(`input file not found: ${file}`);
      const classified = classifyFile(file);
      if (!classified) throw new PlanError(`unsupported input file type: ${file}`);
      localInputs.push(classified);
    }
    media = emptyMedia(); // the named files replace anything inherited
  } else if (inputUrls.length) {
    const kinds: Array<"image" | "video" | "audio"> = [];
    for (const url of inputUrls) {
      let pathname: string;
      try {
        pathname = new URL(url).pathname;
      } catch {
        throw new PlanError(`inputUrl is not a URL: ${url}`);
      }
      const guessed = classifyFile(pathname);
      if (!guessed) {
        throw new PlanError(
          `cannot tell from its extension whether ${url} is an image, video or audio — use a local file with "input" instead`
        );
      }
      kinds.push(guessed.kind);
    }
    media = mediaWith(kinds[0]!, ...inputUrls);
    if (new Set(kinds).size > 1) {
      throw new PlanError(
        `an item's inputs must all be the same kind; this one mixes ${[...new Set(kinds)].join(" and ")}`
      );
    }
  }

  if (new Set(localInputs.map((i) => i.kind)).size > 1) {
    throw new PlanError(
      `an item's inputs must all be the same kind; this one mixes ` +
        `${[...new Set(localInputs.map((i) => i.kind))].join(" and ")}`
    );
  }

  const kind = localInputs[0]?.kind ?? mediaKind(media);
  const attachedCount = localInputs.length || mediaCount(media);

  // Several stills on one prompt is the whole point of a batch-of-photographs
  // challenge. Several clips is not supported anywhere else in the app, and
  // silently sending two videos would be a new behaviour discovered at runtime.
  if (attachedCount > 1 && kind !== "image") {
    throw new PlanError(`an item may attach only one ${kind} clip, not ${attachedCount}`);
  }
  if (inputMode === "none") {
    if (kind) {
      throw new PlanError(
        `challenge "${challenge.slug}" is prompt-only, but this item attaches ${kind} input`
      );
    }
  } else if (!kind && !inputIsOptional(challenge.type)) {
    throw new PlanError(
      `challenge "${challenge.slug}" needs ${inputMode === "clip" ? "a clip" : "an image"}. ` +
        `Point the item at a local file ("input"), a hosted one ("inputUrl"), or an arena session that already has one ("rerunSession").`
    );
  } else if (inputMode === "clip" && kind === "image") {
    throw new PlanError(`challenge "${challenge.slug}" takes a video or audio clip, not a still`);
  } else if (inputMode !== "clip" && kind && kind !== "image") {
    // `kind` is null here only for a challenge whose input is optional (image
    // generation from a prompt alone), which the branch above let through.
    throw new PlanError(`challenge "${challenge.slug}" takes a still image, not a ${kind} clip`);
  }

  // ── Lineup ──
  const { bucket, lineup: presetLineup } = presetLineupFor(challenge.type, savedPresets);
  const asked =
    item.lineup === "preset" || item.lineup === undefined
      ? presetLineup
      : dedupe(item.lineup);

  let models: string[];
  let emptyReason: string;
  if (item.extendSession) {
    const wanted = item.add ? dedupe(item.add) : asked;
    // Already answered means already in the round; a model whose only run in
    // this session failed is fair game (that is a repair, and it is what the
    // operator meant by naming it).
    models = wanted.filter((m) => !session!.answered.includes(m));
    const skipped = wanted.filter((m) => session!.answered.includes(m));
    // Silently dropping these used to be the feature — "name the whole lineup,
    // it resolves to the newcomers". It also swallowed the signal: an extend
    // naming a model the round already holds is far more often a plan that
    // should have been a NEW round than an operator leaning on the filter. The
    // filter still does the work under --force; without it, the plan says what
    // it meant out loud before any money moves.
    if (skipped.length && !force) {
      throw new PlanError(
        `${plural(skipped.length, "model")} already answered in session ${item.extendSession}: ` +
          `${skipped.join(", ")}. An extend is for models the round is MISSING, so naming one it already ` +
          `holds usually means this should have been a new round. Pass --force to add the rest and skip ` +
          `these (they are not re-run either way), or take them out of "add".`
      );
    }
    if (skipped.length) {
      notes.push(`--force: already in this round, skipping: ${skipped.join(", ")}`);
    }
    emptyReason =
      wanted.length === 0
        ? `nothing to add — name models in "add", or save a "${bucket}" preset to inherit one`
        : "every model named is already in that round — nothing to add";
  } else if (item.rerunSession && !item.lineup) {
    models = session!.attempted; // re-run what the round ran
    emptyReason = "that round has no models to re-run";
  } else {
    models = asked;
    emptyReason = `no models to run (the "${bucket}" preset is empty — name a lineup explicitly)`;
  }

  if (models.length === 0) throw new PlanError(emptyReason);

  // ── Params ──
  const effortRaw = item.effort !== undefined ? item.effort : plan.effort;
  const effort = parseReasoningEffort(effortRaw);
  if ("error" in effort) throw new PlanError(`effort ${effort.error}`);

  const fable = models.filter(isFableModel);
  const missingPhrase = fable.length
    ? fableEffortMissingPhrase(effort.value, [plan.name, item.label])
    : null;
  if (missingPhrase) {
    throw new PlanError(
      `${fable.join(", ")} must run at "effort": "medium" (this item has ` +
        `${effort.value ? `"${effort.value}"` : "no effort, which means the model's own default"}). ` +
        `Fable 5.2 at its default spent all 128,000 tokens thinking and answered nothing ($5.12, 2026-11-09). ` +
        `To run it at "${effort.value ?? "default"}" on purpose, put "${missingPhrase}" in the plan's "name" ` +
        `or this item's "label". If the rest of the lineup runs at another effort, give Fable its own item.`
    );
  }

  const label =
    item.label ??
    (item.extendSession
      ? `${challenge.slug} +${models.length}`
      : item.rerunSession
        ? `${challenge.slug} (rerun)`
        : challenge.slug);

  // Whether this item may use the Batch API at all. Three gates, in order of
  // authority: the item's own setting, then the plan's, then --batch-api. And
  // then the hard one — the endpoint is text-only, so an item carrying input
  // media is refused HERE, with a printed note, rather than at submission.
  // OpenRouter validates asynchronously: a request it will not accept is
  // accepted at POST and turns up hours later as a failed batch, which is the
  // worst possible moment to learn that a round never ran.
  let batchApi = item.batchApi ?? plan.batchApi ?? cliBatchApi;
  if (batchApi && (mediaCount(media) > 0 || localInputs.length > 0)) {
    notes.push(
      "batch API skipped for this item: it attaches input media, and the endpoint is text-only"
    );
    batchApi = false;
  }
  if (batchApi && challenge.type === "video") {
    notes.push("batch API skipped for this item: video clips go through the asynchronous videos endpoint");
    batchApi = false;
  }
  if (batchApi && (challenge.type === "image" || challenge.type === "tts")) {
    notes.push(
      `batch API skipped for this item: a "${challenge.type}" challenge needs the \`modalities\` ` +
        "field, which the endpoint rejects"
    );
    batchApi = false;
  }

  return {
    index,
    key: `${index}:${item.extendSession ?? item.rerunSession ?? challenge.slug}`,
    label,
    mode: item.extendSession ? "extend" : "new",
    challengeId: challenge.id,
    challengeSlug: challenge.slug,
    challengeTitle: challenge.title,
    challengeType: challenge.type,
    benchmarkSlug: challenge.benchmark.slug,
    challengeVersionId: version.id,
    versionLabel: `v${version.majorVersion}.${version.minorVersion}`,
    promptChars: version.openingPrompt.length,
    callsPerRun:
      challenge.chainMode === "composite"
        ? parseCompositePrompt(version.openingPrompt).parts.length *
          compositeTakes(challenge.maxTurns, parseCompositePrompt(version.openingPrompt).parts.length)
        : 1,
    arenaSessionId: item.extendSession ?? newSessionId(),
    models,
    media,
    localInputs,
    maxTokens: item.maxTokens ?? challenge.defaultMaxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
    temperature: item.temperature ?? plan.temperature ?? 0.3,
    effort: effort.value,
    hostPin: item.hostPin ?? null,
    challengeEffort: isReasoningEffort(challenge.defaultReasoningEffort)
      ? challenge.defaultReasoningEffort
      : null,
    notes,
    batchApi,
  };
}

function liveVersion(challengeId: string, majorVersion: number, minorVersion: number) {
  return prisma.challengeVersion.findFirst({
    where: { challengeId, majorVersion, minorVersion },
    select: { id: true, majorVersion: true, minorVersion: true, openingPrompt: true },
  });
}

// ─── Cost estimate ──────────────────────────────────────────────────────────
//
// The Arena's worst-case formula, same constants: every model is assumed to fill
// its whole output ceiling, and media is charged at the coarse per-second rates
// Gemini publishes. A clip's duration isn't known here (nothing decodes video in
// this process), so it falls back to the same ASSUMED_CLIP_SECONDS the Arena
// uses when the browser hasn't read it yet — showing $0.00 for an unmeasured
// clip is the one wrong answer.

type Catalog = Map<
  string,
  {
    prompt: number | null;
    completion: number | null;
    /** The whole pricing map, for image_output. */
    pricing: Record<string, unknown>;
    /** Image out and not text — the images endpoint. */
    imageOnly: boolean;
    /** What its image runs have been billed here; see imageRunWorstCaseUsd. */
    imageRunHistory: ImageRunHistory | null;
    /** Video models only: OpenRouter's row (durations, SKUs) and the most one clip has cost here. */
    videoSpec: VideoModelSpec | null;
    videoRunHistory: ImageRunHistory | null;
  }
>;

async function loadCatalog(opts: { video?: boolean } = {}): Promise<Catalog> {
  const rows = await prisma.openRouterModel.findMany({
    select: { id: true, pricing: true, outputModalities: true },
  });
  const history = await loadImageRunHistory();
  // Only fetched for a plan that has a video item: it is a network call.
  const videoSpecs = opts.video ? await loadVideoModelSpecs() : null;
  const videoHistory = opts.video ? await loadMediaRunHistory("video") : null;
  const catalog: Catalog = new Map();
  for (const row of rows) {
    let pricing: Record<string, unknown> = {};
    try {
      pricing = JSON.parse(row.pricing);
    } catch {
      // A row with unparseable pricing counts as "no pricing data", below.
    }
    let outputs: unknown = [];
    try {
      outputs = JSON.parse(row.outputModalities);
    } catch {
      // Unparseable modalities: treated as a chat model, the safe default.
    }
    const out = Array.isArray(outputs) ? outputs : [];
    catalog.set(row.id, {
      prompt: parsePrice(pricing.prompt),
      completion: parsePrice(pricing.completion),
      pricing,
      imageOnly: out.includes("image") && !out.includes("text"),
      imageRunHistory: history.get(row.id) ?? null,
      videoSpec: videoSpecs?.get(row.id) ?? null,
      videoRunHistory: videoHistory?.get(row.id) ?? null,
    });
  }
  return catalog;
}

// Which of an item's columns go to the Batch API and which are called now.
//
// The split is decided here rather than inside runItem so the ESTIMATE and the
// RUN cannot disagree about it — the printed "≤ $x" for an item has to be the
// arithmetic the loop then performs, or the dry run is describing a different
// plan than the one that executes.
export type ModelSplit = { sync: string[]; batch: string[] };

export function splitModels(
  item: ResolvedItem,
  pricing: Map<string, BatchPricing>,
  minPricePerM: number
): ModelSplit {
  if (!item.batchApi) return { sync: item.models, batch: [] };
  const sync: string[] = [];
  const batch: string[] = [];
  for (const model of item.models) {
    // A `script/…` id is served by a local CLI, not by OpenRouter at all, so it
    // has no batch endpoint to go to no matter what it costs.
    if (model.startsWith("script/")) sync.push(model);
    else if (shouldBatch(pricing.get(model), minPricePerM)) batch.push(model);
    else sync.push(model);
  }
  return { sync, batch };
}

function estimateItem(
  item: ResolvedItem,
  catalog: Catalog,
  pricing?: Map<string, BatchPricing>,
  split?: ModelSplit
): { usd: number; batchUsd: number; unpriced: string[] } {
  const kind = item.localInputs[0]?.kind ?? mediaKind(item.media);
  // Images are charged per image, so a twelve-photograph item must not be
  // estimated as one — that is the difference between a $2 batch and a $20 one,
  // and the spend cap is checked against this number before anything is spent.
  const imageCount = item.localInputs.length || item.media.imageUrls.length || 1;
  const imageInputs = item.localInputs.length || item.media.imageUrls.length;
  const mediaTokens =
    kind === "image"
      ? IMAGE_TOKENS_ESTIMATE * imageCount
      : kind === "video"
        ? ASSUMED_CLIP_SECONDS * VIDEO_TOKENS_PER_SECOND
        : kind === "audio"
          ? ASSUMED_CLIP_SECONDS * AUDIO_TOKENS_PER_SECOND
          : 0;
  const promptTokens = item.promptChars / 4 + mediaTokens;

  const batched = new Set(split?.batch ?? []);

  let usd = 0;
  let batchUsd = 0;
  const unpriced: string[] = [];
  for (const model of item.models) {
    // A batched column is priced off the `:batch` catalog row — the number
    // OpenRouter actually publishes — rather than off a flat 50% of the
    // standard one, because non-token components are not uniformly discounted.
    if (batched.has(model)) {
      const p = pricing?.get(model);
      if (p) {
        batchUsd += batchWorstCase(p, promptTokens, item.maxTokens);
        continue;
      }
    }
    const price = catalog.get(model);
    // A clip is billed per second of video. List price from the SKUs, never
    // below what one clip from this model has actually cost here.
    if (item.challengeType === "video") {
      const resolved = resolveVideoSettings(price?.videoSpec);
      const list = resolved.ok
        ? videoCostUsd(price?.videoSpec, resolved.settings, { inputImages: imageInputs }).usd
        : null;
      const usdClip = list ?? price?.videoRunHistory?.maxCostUsd ?? null;
      if (usdClip == null) unpriced.push(model);
      else usd += Math.max(usdClip, price?.videoRunHistory?.maxCostUsd ?? 0);
      continue;
    }
    // Image generation is billed per image, which the token formula below
    // cannot see: it priced Flux and Seedream at $0 and the 2026-10-06 Nano
    // Banana plan at $2.55 for $3.08 billed. See imageRunWorstCaseUsd.
    if (item.challengeType === "image" && price) {
      const image = imageRunWorstCaseUsd({
        modelId: model,
        pricing: price.pricing,
        imageOnly: price.imageOnly,
        promptTokens,
        maxTokens: item.maxTokens,
        history: price.imageRunHistory,
      });
      if (image.usd == null) unpriced.push(model);
      else usd += image.usd;
      continue;
    }
    if (!price || (price.prompt === null && price.completion === null)) {
      unpriced.push(model);
      continue;
    }
    usd += ((price.prompt ?? 0) * promptTokens + (price.completion ?? 0) * item.maxTokens) * item.callsPerRun;
  }
  return { usd, batchUsd, unpriced };
}

// ─── Ledger ─────────────────────────────────────────────────────────────────
//
// Rewritten after every item, so a killed batch can be resumed and a finished
// one can be read back weeks later to find which session held which round.

type LedgerRun = {
  model: string;
  /** "queued" — submitted to the Batch API and not answered yet. See pnpm batch-poll. */
  status: "done" | "error" | "queued";
  runId: string | null;
  costUsd: number;
  error?: string;
  /** Set on queued runs: the OpenRouter batch carrying this column. */
  batchId?: string;
};
type LedgerItem = {
  key: string;
  label: string;
  challenge: string;
  arenaSessionId: string;
  version: string;
  /**
   * "queued" — every column of this round went to the Batch API and none has
   * landed yet. Distinct from "done" so --resume skips it (re-running would
   * submit the same round twice) and from "failed" so nobody reads an
   * outstanding round as a lost one.
   */
  status: "done" | "failed" | "queued";
  startedAt: string;
  finishedAt: string;
  costUsd: number;
  runs: LedgerRun[];
  arenaUrl: string;
  /** Every OpenRouter batch id this item submitted to, for `pnpm batch-poll`. */
  batchIds?: string[];
};
type Ledger = { plan: string; startedAt: string; items: LedgerItem[] };

function ledgerPathFor(planPath: string): string {
  const base = path.basename(planPath).replace(/\.json$/i, "");
  return path.join(process.cwd(), "data", "batch-runs", `${base}.json`);
}

// ─── Stopping ───────────────────────────────────────────────────────────────
//
// OpenRouter cannot cancel a request. Once one is sent it is billed whether or
// not anyone waits for the answer, so killing batch-run mid-request pays for the
// tokens, loses the answer and strands the run row at "running". A stop is
// therefore only ever honored BETWEEN items:
//
//   - Before each item there is a short countdown (`breakSeconds`, default 5).
//     A stop during it means that item never starts.
//   - `pnpm batch-stop <plan>` writes a stop file next to the ledger. It is the
//     way for a script or an agent to stop a run without killing the process.
//   - Ctrl-C while a request is in flight lets it finish, records it, and stops
//     before the next item. A second Ctrl-C quits anyway, and says what that costs.
//
// --resume picks up from the first item that did not run.

function stopFilePathFor(planPath: string): string {
  const base = path.basename(planPath).replace(/\.json$/i, "");
  return path.join(process.cwd(), "data", "batch-runs", `${base}.stop`);
}

let stopFile: string | null = null;
let interrupted = false;
let requestsInFlight = false;

function stopRequested(): boolean {
  return interrupted || (stopFile !== null && fs.existsSync(stopFile));
}

function installStopHandler(): void {
  process.on("SIGINT", () => {
    if (!requestsInFlight) {
      // Nothing billed is pending; the ledger is written after every item.
      console.log("\nstopped (Ctrl-C) with no request in flight.");
      process.exit(130);
    }
    if (interrupted) {
      console.log(
        "\nquitting with a request in flight: OpenRouter still bills it, the answer is lost, and the run row stays \"running\" until the reaper marks it."
      );
      process.exit(130);
    }
    interrupted = true;
    console.log(
      "\nstop requested. A request is in flight and already billed, so it finishes and is recorded first; nothing after it starts." +
        "\n  Ctrl-C again quits now and loses that answer."
    );
  });
}

/** Countdown before an item. Returns true if a stop was requested during it. */
async function breakBefore(label: string, seconds: number, planPath: string): Promise<boolean> {
  if (stopRequested()) return true;
  if (seconds <= 0) return false;
  console.log(
    `\nnext: ${label} in ${seconds}s · stop now with Ctrl-C or \`pnpm batch-stop ${planPath}\``
  );
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until) {
    if (stopRequested()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return stopRequested();
}

function readLedger(file: string): Ledger | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function writeLedger(file: string, ledger: Ledger): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(ledger, null, 2) + "\n", "utf8");
}

// ─── Orphan sweep ───────────────────────────────────────────────────────────
//
// A run row is created before the model is called and only settled by the
// process that made the call. In the app that process is the dev server, which
// outlives any browser tab — but here it is this script, and Ctrl-C leaves rows
// stuck at "running" forever, inflating every count that reads the session.
// One hour is far longer than any single completion, so anything older than that
// was abandoned by definition.

const ORPHAN_AFTER_MS = 60 * 60 * 1000;

async function reapOrphans(): Promise<number> {
  const cutoff = new Date(Date.now() - ORPHAN_AFTER_MS);
  const { count } = await prisma.run.updateMany({
    where: { status: "running", startedAt: { lt: cutoff } },
    data: {
      status: "failed",
      completedAt: new Date(),
      errorMessage: "Abandoned — the process that started this run exited before it returned.",
    },
  });
  return count;
}

// ─── Running ────────────────────────────────────────────────────────────────

// Cheap models bill in millionths, and rounding those to "$0.0000" reads as
// free — which is exactly the wrong impression to give about a batch that runs
// unattended. Precision grows as the number shrinks.
function money(usd: number): string {
  if (usd >= 1) return `$${usd.toFixed(2)}`;
  if (usd >= 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(6)}`;
}

function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, "0")}s`;
}

/** Local wall-clock time, for lines about work that outlives this process. */
function clock(at: Date = new Date()): string {
  return at.toTimeString().slice(0, 8);
}

function plural(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

/** Pad to a fixed column so the estimate and summary tables line up. */
function col(text: string, width: number): string {
  return text.length > width ? text.slice(0, width - 1) + "…" : text.padEnd(width);
}

/** Run `fn` over `items`, at most `limit` at a time (0 = no limit). */
const errorText = (err: unknown) =>
  (err instanceof Error ? `${err.name}: ${err.message}` : String(err)).replace(/\s+/g, " ").slice(0, 400);

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  if (limit <= 0 || limit >= items.length) {
    // A rejection here used to vanish: the item then printed "nothing to answer
    // yet · 0s" with no run row and no reason. On 2026-11-10 that hid a throw in
    // executeRun (three batch-run processes starting in the same second) that
    // left an open write transaction holding the database lock. Say it.
    return (await Promise.allSettled(items.map(fn))).map((r, i) => {
      if (r.status === "fulfilled") return r.value;
      console.log(`      ✗ ${String(items[i])} threw before a result: ${errorText(r.reason)}`);
      return undefined as R;
    });
  }
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      for (let i = next++; i < items.length; i = next++) {
        try {
          results[i] = await fn(items[i]);
        } catch (err) {
          console.log(`      ✗ ${String(items[i])} threw before a result: ${errorText(err)}`);
          results[i] = undefined as R;
        }
      }
    })
  );
  return results;
}

type ModelOutcome = {
  model: string;
  status: "done" | "error" | "queued";
  runId: string | null;
  costUsd: number;
  error?: string;
  batchId?: string;
};

async function runModelsOnce(
  item: ResolvedItem,
  models: string[],
  media: RunInputMedia,
  concurrency: number
): Promise<ModelOutcome[]> {
  return mapWithConcurrency(models, concurrency, async (model) => {
    const startedAt = Date.now();
    const outcome = await executeRun({
      challengeId: item.challengeId,
      model,
      maxTokens: item.maxTokens,
      temperature: item.temperature,
      reasoningEffort: item.effort,
      media,
      arenaSessionId: item.arenaSessionId,
      // Always pinned, for a new round as much as for an extend: resolving the
      // version once up front means every model in the item answers the same
      // prompt even if the challenge is edited while the batch is running.
      challengeVersionId: item.challengeVersionId,
      ...(item.hostPin
        ? { host: { tag: item.hostPin, name: item.hostPin, quantization: "unknown", contextLength: null } }
        : {}),
      logTag: "batch",
    });

    if (outcome.ok) {
      const cost = outcome.run.totalCostUsd ?? 0;
      console.log(
        `      ✓ ${model.padEnd(34)} ${duration(Date.now() - startedAt).padStart(6)}  ${money(cost)}`
      );
      // The effort a plan asks for is not always the effort that goes out:
      // resolveReasoningEffort drops it for any model the catalog says takes no
      // reasoning parameter, and the run row then records null — the truth, but
      // a silent one. The item header above has already announced the ask, so
      // without this line the terminal says a round ran at "low" while part of
      // it ran at the provider's default and nothing ever disagrees. The Arena
      // says the same thing before the fact ("reaches 5 of 8"); a batch job has
      // no before, so it says it here.
      if (item.effort && outcome.run.reasoningEffort !== item.effort) {
        console.log(
          `        ! effort "${item.effort}" was NOT sent to this model — the catalog says it takes no ` +
            `reasoning parameter, so it ran at the provider default.\n` +
            `          Run pnpm db:sync-models if you believe that is out of date.`
        );
      }
      return { model, status: "done" as const, runId: outcome.run.id, costUsd: cost };
    }

    const detail = outcome.details ?? outcome.error;
    const message = friendlyError(outcome.upstreamStatus, detail);
    console.log(`      ✗ ${model.padEnd(34)} ${message}`);
    return { model, status: "error" as const, runId: outcome.runId, costUsd: 0, error: message };
  });
}

// ─── Submitting an item's expensive columns to the Batch API ────────────────
//
// One OpenRouter batch carries one model, so a round's batched columns become
// one submission per model. Every request in it is stamped with `custom_id` =
// the Run id it will answer, which is the entire mapping back: `pnpm batch-poll`
// reads the results and settles the rows they name.
//
// Submission happens WHEN THE ITEM RUNS, not up front for the whole plan. That
// keeps the runner's shape — items are still processed in order, and an item's
// money is still committed at the item — and it costs nothing, since the 24-hour
// window is per batch and item six's submission trails item one's by seconds.
async function submitBatchColumns(
  item: ResolvedItem,
  models: string[],
  pricing: Map<string, BatchPricing>
): Promise<{ outcomes: ModelOutcome[]; batchIds: string[] }> {
  const outcomes: ModelOutcome[] = [];
  const batchIds: string[] = [];

  for (const model of models) {
    const prepared = await prepareRunForBatch({
      challengeId: item.challengeId,
      model,
      maxTokens: item.maxTokens,
      temperature: item.temperature,
      reasoningEffort: item.effort,
      media: item.media,
      arenaSessionId: item.arenaSessionId,
      challengeVersionId: item.challengeVersionId,
      logTag: "batch",
    });

    if (!prepared.ok) {
      const failure = prepared.outcome as Extract<ExecuteRunOutcome, { ok: false }>;
      const message = failure.details ?? failure.error;
      console.log(`      ✗ ${model.padEnd(34)} ${message}`);
      outcomes.push({ model, status: "error", runId: failure.runId, costUsd: 0, error: message });
      continue;
    }

    // One model per batch: the endpoint takes a single batch-level `model` that
    // applies to every request in it.
    const requests: BatchRequestItem[] = [prepared.request];

    try {
      const submitted = await submitBatch({ model, requests });
      await markRunsQueued([prepared.runId], submitted.id);
      batchIds.push(submitted.id);

      const p = pricing.get(model);
      const ceiling = p
        ? batchWorstCase(p, item.promptChars / 4, item.maxTokens)
        : 0;
      console.log(
        `      ⏳ ${model.padEnd(34)} submitted ${clock()}  ${submitted.id}` +
          (ceiling ? `  ≤ ${money(ceiling)}` : "")
      );
      outcomes.push({
        model,
        status: "queued",
        runId: prepared.runId,
        costUsd: 0,
        batchId: submitted.id,
      });
    } catch (err) {
      // The row exists and is sitting at "queued" with no batch to settle it.
      // Fail it here rather than leaving it outstanding forever: a run nothing
      // will ever answer must not read as one that is still coming.
      const message = err instanceof Error ? err.message : String(err);
      await prisma.run.update({
        where: { id: prepared.runId },
        data: {
          status: "failed",
          completedAt: new Date(),
          errorMessage: `Batch submission failed: ${message}`,
        },
      });
      console.log(`      ✗ ${model.padEnd(34)} batch submission failed — ${message}`);
      outcomes.push({
        model,
        status: "error",
        runId: prepared.runId,
        costUsd: 0,
        error: message,
      });
    }
  }

  return { outcomes, batchIds };
}

async function runItem(
  item: ResolvedItem,
  position: string,
  plan: Plan,
  concurrency: number,
  pricing: Map<string, BatchPricing>,
  split: ModelSplit
): Promise<LedgerItem> {
  const startedAt = new Date();
  const arenaUrl = `/benchmarks/${item.benchmarkSlug}/challenges/${item.challengeSlug}/arena?session=${item.arenaSessionId}`;

  console.log(
    `\n${position} ${item.label} · ${item.versionLabel} · ${plural(item.models.length, "model")} · ` +
      `${item.maxTokens} max tokens · effort ${formatReasoningEffort(item.effort ?? item.challengeEffort)}` +
      (split.batch.length ? ` · ${split.batch.length} via batch API` : "")
  );
  console.log(`      ${item.mode === "extend" ? "joining" : "session"} ${item.arenaSessionId}`);
  for (const note of item.notes) console.log(`      note: ${note}`);

  // The input is uploaded once and every model in the item is given the same
  // URL — same rule as the Arena, and the reason a re-run of a session costs no
  // upload at all.
  let media = item.media;
  if (item.localInputs.length) {
    const urls: string[] = [];
    for (const local of item.localInputs) {
      const bytes = fs.readFileSync(local.filePath);
      const stored = await storeBuffer(
        bytes,
        "batch-inputs",
        path.basename(local.filePath),
        local.contentType
      );
      urls.push(stored.publicUrl);
      console.log(`      uploaded ${path.basename(local.filePath)} → ${stored.publicUrl}`);
    }
    // Uploaded in plan order, so the models see them in plan order.
    media = mediaWith(item.localInputs[0]!.kind, ...urls);
  }

  const byModel = new Map<string, ModelOutcome>();

  // The expensive columns go out first and come back tomorrow; the rest are
  // answered now. Submitting before running means the 24-hour clock starts
  // before the synchronous columns spend their minutes, which is free.
  let batchIds: string[] = [];
  let queuedHere = 0;
  if (split.batch.length) {
    const submitted = await submitBatchColumns(item, split.batch, pricing);
    batchIds = submitted.batchIds;
    for (const outcome of submitted.outcomes) byModel.set(outcome.model, outcome);
    queuedHere = submitted.outcomes.filter((o) => o.status === "queued").length;
  }

  // What the next stretch of silence is. Nothing in this process polls a
  // submitted batch — the runs sit at "queued" and pnpm batch-poll collects
  // them later — but the terminal goes quiet here for as long as the
  // synchronous columns take, and a quiet terminal under two ⏳ lines reads as
  // a script waiting on the batch endpoint. Say which columns are answering
  // now, and that the queued ones are not what is being waited for.
  if (queuedHere) {
    console.log(
      `      ${plural(queuedHere, "column")} with the batch API, answering within 24h — ` +
        `nothing here waits for ${queuedHere === 1 ? "it" : "them"}; collect with \`pnpm batch-poll\``
    );
  }
  if (split.sync.length) {
    console.log(
      `      answering now (${clock()}): ${split.sync.join(", ")}`
    );
  }

  for (const outcome of await runModelsOnce(item, split.sync, media, concurrency)) {
    if (outcome) byModel.set(outcome.model, outcome);
  }

  // Retry passes over whatever errored, only when the plan asks for them. The
  // default is 0 (Johanna, 2026-11-09): an error can arrive after the tokens
  // were billed, and the retry runs outside the per-item spend check.
  // Retries cover the synchronous columns only. A batched column that failed
  // cannot be retried here — its answer is hours away — so the poller reports it
  // and re-running it is a decision for whoever reads that.
  const passes = plan.retries ?? 0;
  for (let pass = 1; pass <= passes; pass++) {
    if (stopRequested()) break;
    const failed = [...byModel.values()]
      .filter((o) => o.status === "error" && !split.batch.includes(o.model))
      .map((o) => o.model);
    if (failed.length === 0) break;
    console.log(`      retry ${pass}/${passes} → ${plural(failed.length, "model")}`);
    for (const outcome of await runModelsOnce(item, failed, media, concurrency)) {
      if (outcome) byModel.set(outcome.model, outcome);
    }
  }

  const runs = [...byModel.values()];
  const done = runs.filter((r) => r.status === "done").length;
  const queued = runs.filter((r) => r.status === "queued").length;
  const costUsd = runs.reduce((sum, r) => sum + r.costUsd, 0);
  const finishedAt = new Date();

  const answeredNow = runs.length - queued;
  console.log(
    "      " +
      // An item whose every column went to the batch API answered nothing yet,
      // and "0/0 done" reads like a round that failed rather than one that has
      // not come back. Say what actually happened instead.
      (answeredNow > 0 ? `${done}/${answeredNow} done` : "nothing to answer yet") +
      (queued ? ` · ${queued} queued for the batch API` : "") +
      ` · ${money(costUsd)} · ${duration(finishedAt.getTime() - startedAt.getTime())}`
  );

  return {
    key: item.key,
    label: item.label,
    challenge: item.challengeSlug,
    arenaSessionId: item.arenaSessionId,
    version: item.versionLabel,
    // "failed" only when the whole round produced nothing — individual model
    // failures are recorded per run and are not a reason to call the item lost.
    // A round whose every column is still with the Batch API is neither: it is
    // "queued", so --resume skips it rather than submitting it a second time.
    status: done > 0 ? "done" : queued > 0 ? "queued" : "failed",
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    costUsd,
    runs: runs.map(({ model, status, runId, costUsd, error, batchId }) => ({
      model,
      status,
      runId,
      costUsd,
      ...(error ? { error } : {}),
      ...(batchId ? { batchId } : {}),
    })),
    arenaUrl,
    ...(batchIds.length ? { batchIds: dedupe(batchIds) } : {}),
  };
}

// ─── main ───────────────────────────────────────────────────────────────────

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.verbose) process.env.DEVLOG_QUIET = "1";

  if (!fs.existsSync(opts.planPath)) {
    console.error(`plan not found: ${opts.planPath}`);
    process.exit(2);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(opts.planPath, "utf8"));
  } catch (err) {
    console.error(`plan is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }
  // Before the reaper, the database or the catalog: a malformed plan touches nothing.
  const shapeProblems = planShapeProblems(parsed);
  if (shapeProblems.length) {
    console.error(
      `\n${path.basename(opts.planPath)}: ${plural(shapeProblems.length, "problem")} — fix the file, nothing was run:\n`
    );
    console.error(shapeProblems.map((p) => `  ${p}`).join("\n"));
    process.exit(2);
  }
  const plan = parsed as Plan;

  console.log(
    `\n${plan.name ?? path.basename(opts.planPath)} — ${plural(plan.items.length, "item")}`
  );

  // Answers a previous process was paid for but could not write (lib/runSpool.ts).
  // Before the orphan sweep, which would otherwise mark their rows failed first.
  if (!opts.dryRun) {
    const recovered = await recoverSpool({ log: (line) => console.log(line) });
    if (recovered.length) console.log(`run-spool: ${recovered.length} leftover answer file(s) handled (see above)`);
  }

  if (opts.reap && !opts.dryRun) {
    const reaped = await reapOrphans();
    if (reaped > 0) {
      console.log(`swept ${reaped} run(s) left "running" by an earlier process (see --no-reap)`);
    }
  }

  // ── Resolve everything before spending anything ──
  const savedPresets = readSavedPresets();
  const resolved: ResolvedItem[] = [];
  const problems: string[] = [];
  for (const [index, item] of plan.items.entries()) {
    try {
      resolved.push(
        await resolveItem(item, index, plan, savedPresets, opts.batchApi, opts.force)
      );
    } catch (err) {
      problems.push(`  item ${index + 1}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (problems.length) {
    console.error(`\n${plural(problems.length, "item")} could not be resolved — nothing was run:\n`);
    console.error(problems.join("\n"));
    process.exit(1);
  }

  // A misspelled model id is a run that 404s after the item has started, and a
  // retired one fails the same way. Presets and reruns are included: this checks
  // what each item resolved to, not only what the file typed.
  const known = await prisma.openRouterModel.findMany({
    where: { id: { in: dedupe(resolved.flatMap((i) => i.models)) } },
    select: { id: true, availableOnOpenRouter: true, isManual: true },
  });
  const knownById = new Map(known.map((m) => [m.id, m]));
  const modelProblems: string[] = [];
  for (const item of resolved) {
    for (const model of item.models) {
      const row = knownById.get(model);
      if (!row) {
        modelProblems.push(`  item ${item.index + 1}: ${model} is not in the model catalog (typo, or run pnpm db:sync-models)`);
      } else if (!row.availableOnOpenRouter && !row.isManual) {
        modelProblems.push(`  item ${item.index + 1}: ${model} is retired — no longer offered on OpenRouter`);
      }
    }
  }
  if (modelProblems.length) {
    console.error(`\n${plural(modelProblems.length, "model")} cannot be run — fix the plan, nothing was run:\n`);
    console.error(modelProblems.join("\n"));
    process.exit(1);
  }

  // ── Estimate ──
  const catalog = await loadCatalog({ video: resolved.some((i) => i.challengeType === "video") });
  // Standard AND `:batch` prices for every model in the plan, in one query.
  const pricing = await batchPricing(dedupe(resolved.flatMap((i) => i.models)));
  const minPricePerM = plan.batchMinPricePerM ?? DEFAULT_BATCH_MIN_PRICE_PER_M;
  // Decided once, here, and reused by the loop below — so the dry run cannot
  // describe a different plan than the one that executes.
  const splits = new Map<string, ModelSplit>(
    resolved.map((item) => [item.key, splitModels(item, pricing, minPricePerM)])
  );

  const unpriced = new Set<string>();
  let estimate = 0;
  let batchEstimate = 0;
  console.log("");
  for (const item of resolved) {
    const split = splits.get(item.key)!;
    const est = estimateItem(item, catalog, pricing, split);
    estimate += est.usd;
    batchEstimate += est.batchUsd;
    est.unpriced.forEach((m) => unpriced.add(m));
    console.log(
      `  ${String(item.index + 1).padStart(2)}. ${col(item.label, 44)} ${item.versionLabel.padEnd(6)} ` +
        `${col(plural(item.models.length, "model"), 10)} ≤ ${money(est.usd)}` +
        (split.batch.length ? `  + ${money(est.batchUsd)} batch (${split.batch.length})` : "")
    );
    // Resolution notes belong HERE as well as in the run log, because --dry-run
    // is the screen whose whole job is "tell me before money moves" — and the
    // most important thing it can say about a plan asking for the batch API is
    // which of its items were quietly refused it.
    for (const note of item.notes) console.log(`      note: ${note}`);
  }
  const totalBatched = [...splits.values()].reduce((n, sp) => n + sp.batch.length, 0);
  console.log(
    `\n  worst case ≤ ${money(estimate + batchEstimate)} for ${plural(resolved.reduce((n, i) => n + i.models.length, 0), "run")}` +
      (totalBatched
        ? `\n  of which ${money(batchEstimate)} is ${plural(totalBatched, "column")} on the batch API` +
          ` — half price, answered within 24h, collected with \`pnpm batch-poll\``
        : "")
  );
  if (totalBatched) {
    // What those same columns would have cost synchronously, because the number
    // that justifies waiting a day is the DIFFERENCE, not the discounted total.
    let syncEquivalent = 0;
    for (const item of resolved) {
      const promptTokens = item.promptChars / 4;
      for (const model of splits.get(item.key)!.batch) {
        const price = catalog.get(model);
        if (!price) continue;
        syncEquivalent +=
          (price.prompt ?? 0) * promptTokens + (price.completion ?? 0) * item.maxTokens;
      }
    }
    console.log(
      `  the same columns run now would be ${money(syncEquivalent)} — batching saves up to ${money(syncEquivalent - batchEstimate)}`
    );
  }
  if (unpriced.size) {
    console.log(
      `  (${plural(unpriced.size, "model")} without pricing data, not counted: ${[...unpriced].join(", ")})`
    );
  }

  // The ceiling that actually binds is the per-item one in the loop below:
  // an item's real cost can never exceed its own worst case, so refusing to
  // START an item that could breach the cap is a genuine guarantee that the cap
  // holds. This up-front total is therefore information, not enforcement — and
  // treating it as enforcement was too strict to be useful, because the worst
  // case assumes every model in the plan fills its entire output ceiling on
  // every challenge, which does not happen. A plan whose worst case is over the
  // cap is usually a plan that will finish well under it; the honest response is
  // to say so and make the operator confirm, not to refuse a run that the loop
  // would have kept inside the ceiling anyway.
  if (plan.maxSpendUsd !== undefined && estimate > plan.maxSpendUsd) {
    console.log(
      `\n  note: that worst case is over this plan's maxSpendUsd (${money(plan.maxSpendUsd)}).\n` +
        `  The ceiling still holds — no item starts if it could take the total past it — but\n` +
        `  the run may stop partway. --resume finishes it later; raising maxSpendUsd runs it in one pass.`
    );
    if (!opts.yes && !opts.dryRun) {
      console.error(`\nrefusing to start: pass --yes to accept that, or raise maxSpendUsd.`);
      process.exit(1);
    }
  }
  if (plan.maxSpendUsd === undefined && !opts.yes && !opts.dryRun) {
    console.error(
      `\nrefusing to start: set "maxSpendUsd" in the plan, or pass --yes to run without a ceiling.`
    );
    process.exit(1);
  }

  if (opts.dryRun) {
    console.log("\n--dry-run: nothing was run.");
    return;
  }

  // ── Run ──
  const ledgerFile = ledgerPathFor(opts.planPath);
  const previous = opts.resume ? readLedger(ledgerFile) : null;
  // "queued" counts as done for resume purposes: those columns are already with
  // OpenRouter, and submitting the item again would buy a second copy of the
  // same round at the same price.
  const alreadyDone = new Set(
    (previous?.items ?? [])
      .filter((i) => i.status === "done" || i.status === "queued")
      .map((i) => i.key)
  );
  if (alreadyDone.size) {
    console.log(`\n--resume: skipping ${plural(alreadyDone.size, "item")} already done`);
  }

  const ledger: Ledger = {
    plan: opts.planPath,
    startedAt: new Date().toISOString(),
    items: (previous?.items ?? []).filter((i) => alreadyDone.has(i.key)),
  };

  const concurrency = plan.concurrency ?? 0;
  const startedAt = Date.now();
  // Two numbers, deliberately: the ceiling covers everything the plan has cost
  // across resumes (that is what a budget for a plan means), while the summary
  // reports what THIS invocation spent — a resumed run that skipped everything
  // spent nothing, and saying otherwise would be a lie about a dollar figure.
  const carried = ledger.items.reduce((sum, i) => sum + i.costUsd, 0);
  let spentNow = 0;

  stopFile = stopFilePathFor(opts.planPath);
  if (fs.existsSync(stopFile)) {
    // Left over from an earlier stop; it asked that run to stop, not this one.
    fs.rmSync(stopFile);
    console.log(`\nremoved a leftover stop file: ${stopFile}`);
  }
  installStopHandler();
  const breakSeconds = plan.breakSeconds ?? 5;
  let stoppedBefore: string | null = null;

  for (const item of resolved) {
    if (alreadyDone.has(item.key)) continue;

    // Check the ceiling against what has ACTUALLY been spent so far plus this
    // item's worst case, not against the up-front estimate: the point of a
    // ceiling is to hold when reality outruns the guess.
    // The ceiling covers the SYNCHRONOUS columns only, and that is a deliberate
    // narrowing rather than an oversight.
    //
    // What made the cap a real guarantee was that an item's true cost can never
    // exceed its own worst case, checked against money already spent. A batched
    // column breaks both halves: it is committed at submission and its cost is
    // not known until it is collected, hours later and in a different process.
    // Enforcing against a guess would turn a guarantee into a rounding error
    // wearing its name.
    //
    // What holds the line instead is `maxTokens`, which is per-column, set by
    // the challenge, and enforced by the provider — a batched column cannot
    // outrun its own output ceiling, and the estimate printed above prices every
    // one of them as if it filled it. The batch total is reported up front and
    // in the ledger; it is simply not what this comparison is about.
    if (plan.maxSpendUsd !== undefined) {
      const est = estimateItem(item, catalog, pricing, splits.get(item.key)).usd;
      if (carried + spentNow + est > plan.maxSpendUsd) {
        console.log(
          `\nstopping before ${item.label}: ${money(carried + spentNow)} spent, this item could add ${money(est)}, ceiling is ${money(plan.maxSpendUsd)}.`
        );
        break;
      }
    }

    if (await breakBefore(item.label, breakSeconds, opts.planPath)) {
      stoppedBefore = item.label;
      break;
    }

    requestsInFlight = true;
    const record = await runItem(
      item,
      `[${item.index + 1}/${resolved.length}]`,
      plan,
      concurrency,
      pricing,
      splits.get(item.key)!
    );
    requestsInFlight = false;
    ledger.items.push(record);
    spentNow += record.costUsd;
    writeLedger(ledgerFile, ledger);
  }

  if (stoppedBefore) {
    console.log(
      `\nstopped by request before ${stoppedBefore}. Nothing was sent for it.` +
        `\n  pnpm batch-run ${opts.planPath} --resume continues from there.`
    );
  }
  if (stopFile && fs.existsSync(stopFile)) fs.rmSync(stopFile);

  // ── Summary ──
  const ran = ledger.items.filter((i) => !alreadyDone.has(i.key));
  const totalRuns = ran.reduce((n, i) => n + i.runs.length, 0);
  const failedRuns = ran.reduce((n, i) => n + i.runs.filter((r) => r.status === "error").length, 0);
  const queuedRuns = ran.reduce((n, i) => n + i.runs.filter((r) => r.status === "queued").length, 0);
  const openBatches = dedupe(ran.flatMap((i) => i.batchIds ?? []));

  console.log(
    `\n${plural(ran.length, "round")} · ${plural(totalRuns, "run")}${failedRuns ? ` (${failedRuns} failed)` : ""} · ` +
      `${money(spentNow)} · ${duration(Date.now() - startedAt)}` +
      (carried > 0 ? `  (plan total ${money(carried + spentNow)})` : "")
  );
  console.log(`ledger: ${ledgerFile}`);

  // The batch columns are the whole reason this run finished in minutes rather
  // than hours, so the last word has to be that the round is NOT finished yet.
  // A summary that reported the synchronous columns and stopped would read as
  // completion, and the rounds would sit half-answered until somebody wondered
  // why a lineup was short.
  if (queuedRuns > 0) {
    console.log(
      `\n${plural(queuedRuns, "column")} ${queuedRuns === 1 ? "is" : "are"} still with the OpenRouter Batch API ` +
        `across ${plural(openBatches.length, "batch")}.` +
        `\n  Collect them with:  pnpm batch-poll` +
        `\n  Nothing is lost if you close this terminal — the runs are recorded as "queued"` +
        `\n  and batch-poll finds them by querying for that. Results arrive within 24 hours.`
    );
  }
  if (ran.length) {
    console.log("\nrounds (open one to review, rate or publish it):");
    for (const item of ran) console.log(`  ${col(item.label, 44)} ${item.arenaUrl}`);
  }
  console.log(
    "\nAll runs are private until published — curate them at /publish, then `pnpm db:publish-snapshot`."
  );
}

main()
  .catch((err) => {
    console.error("\nbatch-run failed:", err instanceof Error ? err.message : err);
    if (err instanceof Error && err.stack) console.error(err.stack);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
