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
//   { "challenge": "the-qa-pass" }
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
// ─── Deliberately not here ──────────────────────────────────────────────────
//
// Firing the Round Review. The judge lives inside POST /api/reviews and would
// need the same extraction executeRun() got before it could run headlessly. The
// summary prints each round's arena URL instead, so reviewing a batch is a click
// per round. That extraction is the obvious next step.

import "dotenv/config"; // MUST be first: lib/openrouter builds its client at
// module load and reads OPENROUTER_API_KEY there, so anything that imports it
// before the env is loaded gets a client with an empty key.
import fs from "node:fs";
import path from "node:path";

import { prisma } from "@/lib/db";
import { executeRun, type RunInputMedia } from "@/lib/runExecution";
import { DEFAULT_MAX_OUTPUT_TOKENS } from "@/lib/openrouter";
import { storeBuffer } from "@/lib/s3";
import {
  parseReasoningEffort,
  formatReasoningEffort,
  type ReasoningEffort,
} from "@/lib/reasoningEffort";
import {
  arenaInputMode,
  presetBucketFor,
  PRESET_BUCKETS,
  parsePrice,
  newSessionId,
  friendlyError,
  IMAGE_TOKENS_ESTIMATE,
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

  /** Let an unversioned old round be extended anyway. See the header. */
  allowUnpinnedVersion?: boolean;
  /** Overrides the generated one in progress output. */
  label?: string;
};

type Plan = {
  name?: string;
  /** Hard ceiling. The estimate is checked before the first call and before each item. */
  maxSpendUsd?: number;
  /** Extra passes over the models that errored, per item. Default 1. */
  retries?: number;
  /** Models in flight per item. Default 0 = all of them, like the Arena. */
  concurrency?: number;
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
};

function parseArgs(argv: string[]): Options {
  const args = argv.filter((a) => a !== "--");
  const flags = new Set(args.filter((a) => a.startsWith("--")));
  const positional = args.filter((a) => !a.startsWith("--"));

  if (positional.length !== 1) {
    console.error(
      "usage: pnpm batch-run <plan.json> [--dry-run] [--resume] [--verbose] [--no-reap] [--yes]"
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
  benchmarkSlug: string;
  challengeVersionId: string;
  versionLabel: string;
  promptChars: number;
  arenaSessionId: string;
  models: string[];
  /** Input already hosted (from a session, or an explicit inputUrl). */
  media: RunInputMedia;
  /** Inputs still on this machine; uploaded when the item runs, not during --dry-run. */
  localInputs: LocalInput[];
  maxTokens: number;
  temperature: number;
  effort: ReasoningEffort | null;
  /** Notes to print under the item header (warnings that aren't fatal). */
  notes: string[];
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
      artifacts: {
        select: { id: true, type: true, url: true, metadata: true, label: true },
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
    answered: dedupe(runs.filter((r) => r.status === "completed").map((r) => r.model)),
    attempted: dedupe(runs.map((r) => r.model)),
  };
}

async function resolveItem(
  item: PlanItem,
  index: number,
  plan: Plan,
  savedPresets: Partial<Record<PresetBucket, string[]>>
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
  } else if (!kind) {
    throw new PlanError(
      `challenge "${challenge.slug}" needs ${inputMode === "clip" ? "a clip" : "an image"}. ` +
        `Point the item at a local file ("input"), a hosted one ("inputUrl"), or an arena session that already has one ("rerunSession").`
    );
  } else if (inputMode === "clip" && kind === "image") {
    throw new PlanError(`challenge "${challenge.slug}" takes a video or audio clip, not a still`);
  } else if (inputMode !== "clip" && kind !== "image") {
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
    if (skipped.length) {
      notes.push(`already in this round, skipping: ${skipped.join(", ")}`);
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

  const label =
    item.label ??
    (item.extendSession
      ? `${challenge.slug} +${models.length}`
      : item.rerunSession
        ? `${challenge.slug} (rerun)`
        : challenge.slug);

  return {
    index,
    key: `${index}:${item.extendSession ?? item.rerunSession ?? challenge.slug}`,
    label,
    mode: item.extendSession ? "extend" : "new",
    challengeId: challenge.id,
    challengeSlug: challenge.slug,
    challengeTitle: challenge.title,
    benchmarkSlug: challenge.benchmark.slug,
    challengeVersionId: version.id,
    versionLabel: `v${version.majorVersion}.${version.minorVersion}`,
    promptChars: version.openingPrompt.length,
    arenaSessionId: item.extendSession ?? newSessionId(),
    models,
    media,
    localInputs,
    maxTokens: item.maxTokens ?? challenge.defaultMaxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
    temperature: item.temperature ?? plan.temperature ?? 0.3,
    effort: effort.value,
    notes,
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

type Catalog = Map<string, { prompt: number | null; completion: number | null }>;

async function loadCatalog(): Promise<Catalog> {
  const rows = await prisma.openRouterModel.findMany({ select: { id: true, pricing: true } });
  const catalog: Catalog = new Map();
  for (const row of rows) {
    let pricing: Record<string, unknown> = {};
    try {
      pricing = JSON.parse(row.pricing);
    } catch {
      // A row with unparseable pricing counts as "no pricing data", below.
    }
    catalog.set(row.id, {
      prompt: parsePrice(pricing.prompt),
      completion: parsePrice(pricing.completion),
    });
  }
  return catalog;
}

function estimateItem(item: ResolvedItem, catalog: Catalog): { usd: number; unpriced: string[] } {
  const kind = item.localInputs[0]?.kind ?? mediaKind(item.media);
  // Images are charged per image, so a twelve-photograph item must not be
  // estimated as one — that is the difference between a $2 batch and a $20 one,
  // and the spend cap is checked against this number before anything is spent.
  const imageCount = item.localInputs.length || item.media.imageUrls.length || 1;
  const mediaTokens =
    kind === "image"
      ? IMAGE_TOKENS_ESTIMATE * imageCount
      : kind === "video"
        ? ASSUMED_CLIP_SECONDS * VIDEO_TOKENS_PER_SECOND
        : kind === "audio"
          ? ASSUMED_CLIP_SECONDS * AUDIO_TOKENS_PER_SECOND
          : 0;
  const promptTokens = item.promptChars / 4 + mediaTokens;

  let usd = 0;
  const unpriced: string[] = [];
  for (const model of item.models) {
    const price = catalog.get(model);
    if (!price || (price.prompt === null && price.completion === null)) {
      unpriced.push(model);
      continue;
    }
    usd += (price.prompt ?? 0) * promptTokens + (price.completion ?? 0) * item.maxTokens;
  }
  return { usd, unpriced };
}

// ─── Ledger ─────────────────────────────────────────────────────────────────
//
// Rewritten after every item, so a killed batch can be resumed and a finished
// one can be read back weeks later to find which session held which round.

type LedgerRun = { model: string; status: "done" | "error"; runId: string | null; costUsd: number; error?: string };
type LedgerItem = {
  key: string;
  label: string;
  challenge: string;
  arenaSessionId: string;
  version: string;
  status: "done" | "failed";
  startedAt: string;
  finishedAt: string;
  costUsd: number;
  runs: LedgerRun[];
  arenaUrl: string;
};
type Ledger = { plan: string; startedAt: string; items: LedgerItem[] };

function ledgerPathFor(planPath: string): string {
  const base = path.basename(planPath).replace(/\.json$/i, "");
  return path.join(process.cwd(), "data", "batch-runs", `${base}.json`);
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

function plural(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

/** Pad to a fixed column so the estimate and summary tables line up. */
function col(text: string, width: number): string {
  return text.length > width ? text.slice(0, width - 1) + "…" : text.padEnd(width);
}

/** Run `fn` over `items`, at most `limit` at a time (0 = no limit). */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  if (limit <= 0 || limit >= items.length) {
    return (await Promise.allSettled(items.map(fn))).map((r) =>
      r.status === "fulfilled" ? r.value : (undefined as R)
    );
  }
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      for (let i = next++; i < items.length; i = next++) {
        try {
          results[i] = await fn(items[i]);
        } catch {
          results[i] = undefined as R;
        }
      }
    })
  );
  return results;
}

type ModelOutcome = { model: string; status: "done" | "error"; runId: string | null; costUsd: number; error?: string };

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

async function runItem(
  item: ResolvedItem,
  position: string,
  plan: Plan,
  concurrency: number
): Promise<LedgerItem> {
  const startedAt = new Date();
  const arenaUrl = `/benchmarks/${item.benchmarkSlug}/challenges/${item.challengeSlug}/arena?session=${item.arenaSessionId}`;

  console.log(
    `\n${position} ${item.label} · ${item.versionLabel} · ${plural(item.models.length, "model")} · ` +
      `${item.maxTokens} max tokens · effort ${formatReasoningEffort(item.effort)}`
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
  for (const outcome of await runModelsOnce(item, item.models, media, concurrency)) {
    if (outcome) byModel.set(outcome.model, outcome);
  }

  // Retry passes over whatever errored. A free endpoint returning 429 in the
  // middle of an unattended batch is the ordinary case, and the retry costs
  // nothing when it fails and saves the round when it works.
  const passes = plan.retries ?? 1;
  for (let pass = 1; pass <= passes; pass++) {
    const failed = [...byModel.values()].filter((o) => o.status === "error").map((o) => o.model);
    if (failed.length === 0) break;
    console.log(`      retry ${pass}/${passes} → ${plural(failed.length, "model")}`);
    for (const outcome of await runModelsOnce(item, failed, media, concurrency)) {
      if (outcome) byModel.set(outcome.model, outcome);
    }
  }

  const runs = [...byModel.values()];
  const done = runs.filter((r) => r.status === "done").length;
  const costUsd = runs.reduce((sum, r) => sum + r.costUsd, 0);
  const finishedAt = new Date();

  console.log(
    `      ${done}/${runs.length} done · ${money(costUsd)} · ${duration(finishedAt.getTime() - startedAt.getTime())}`
  );

  return {
    key: item.key,
    label: item.label,
    challenge: item.challengeSlug,
    arenaSessionId: item.arenaSessionId,
    version: item.versionLabel,
    // "failed" only when the whole round produced nothing — individual model
    // failures are recorded per run and are not a reason to call the item lost.
    status: done > 0 ? "done" : "failed",
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    costUsd,
    runs: runs.map(({ model, status, runId, costUsd, error }) => ({
      model,
      status,
      runId,
      costUsd,
      ...(error ? { error } : {}),
    })),
    arenaUrl,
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
  const plan: Plan = JSON.parse(fs.readFileSync(opts.planPath, "utf8"));
  if (!Array.isArray(plan.items) || plan.items.length === 0) {
    console.error("plan has no items");
    process.exit(2);
  }

  console.log(
    `\n${plan.name ?? path.basename(opts.planPath)} — ${plural(plan.items.length, "item")}`
  );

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
      resolved.push(await resolveItem(item, index, plan, savedPresets));
    } catch (err) {
      problems.push(`  item ${index + 1}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (problems.length) {
    console.error(`\n${plural(problems.length, "item")} could not be resolved — nothing was run:\n`);
    console.error(problems.join("\n"));
    process.exit(1);
  }

  // ── Estimate ──
  const catalog = await loadCatalog();
  const unpriced = new Set<string>();
  let estimate = 0;
  console.log("");
  for (const item of resolved) {
    const est = estimateItem(item, catalog);
    estimate += est.usd;
    est.unpriced.forEach((m) => unpriced.add(m));
    console.log(
      `  ${String(item.index + 1).padStart(2)}. ${col(item.label, 44)} ${item.versionLabel.padEnd(6)} ` +
        `${col(plural(item.models.length, "model"), 10)} ≤ ${money(est.usd)}`
    );
  }
  console.log(
    `\n  worst case ≤ ${money(estimate)} for ${plural(resolved.reduce((n, i) => n + i.models.length, 0), "run")}`
  );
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
  const alreadyDone = new Set(
    (previous?.items ?? []).filter((i) => i.status === "done").map((i) => i.key)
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

  for (const item of resolved) {
    if (alreadyDone.has(item.key)) continue;

    // Check the ceiling against what has ACTUALLY been spent so far plus this
    // item's worst case, not against the up-front estimate: the point of a
    // ceiling is to hold when reality outruns the guess.
    if (plan.maxSpendUsd !== undefined) {
      const est = estimateItem(item, catalog).usd;
      if (carried + spentNow + est > plan.maxSpendUsd) {
        console.log(
          `\nstopping before ${item.label}: ${money(carried + spentNow)} spent, this item could add ${money(est)}, ceiling is ${money(plan.maxSpendUsd)}.`
        );
        break;
      }
    }

    const record = await runItem(item, `[${item.index + 1}/${resolved.length}]`, plan, concurrency);
    ledger.items.push(record);
    spentNow += record.costUsd;
    writeLedger(ledgerFile, ledger);
  }

  // ── Summary ──
  const ran = ledger.items.filter((i) => !alreadyDone.has(i.key));
  const totalRuns = ran.reduce((n, i) => n + i.runs.length, 0);
  const failedRuns = ran.reduce((n, i) => n + i.runs.filter((r) => r.status === "error").length, 0);

  console.log(
    `\n${plural(ran.length, "round")} · ${plural(totalRuns, "run")}${failedRuns ? ` (${failedRuns} failed)` : ""} · ` +
      `${money(spentNow)} · ${duration(Date.now() - startedAt)}` +
      (carried > 0 ? `  (plan total ${money(carried + spentNow)})` : "")
  );
  console.log(`ledger: ${ledgerFile}`);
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
