// Is anything still defaulting to last season's models?
//
// Two defaults decide which models a recording actually uses, and neither is
// chosen at record time:
//
//   • the Arena's preselected lineup — PRESET_BUCKETS in arenaShared, or
//     data/arena-preset.json once one has been saved from the UI (the file
//     wins). Whatever is ticked when the Arena opens is what gets run.
//   • the Round Review's judge — Challenge.reviewModel, else
//     Benchmark.reviewModel, else FALLBACK_JUDGE_MODEL. A stored judge is worse
//     than a stale lineup, because nothing on screen says which model graded.
//
// Both are constants (or rows) that nobody edits, sitting under a catalog that
// moves every couple of weeks. The failure is silent and expensive: a round
// recorded against gemini-3.5-flash three months after 3.7 shipped, and the only
// person who notices is a commenter saying the video was outdated on release. So
// the sync that moves the catalog is the thing that should say the defaults
// moved with it.
//
// Two kinds of stale, kept apart because they are not the same problem:
//
//   superseded — a model with the SAME family name and a HIGHER version number
//                is available (claude-opus-4.8 → claude-opus-5). Unambiguous.
//                This is the case worth shouting about.
//   outranked  — no direct successor, but the vendor has shipped a later
//                generation that fits this slot (qwen3.7-plus, with qwen3.8-max
//                on the shelf). A judgement call, so it suggests rather than
//                asserts.
//
// and two that are outright broken: `retired` (the feed dropped it) and
// `unknown` (never in the catalog — a typo, or a manual id).
//
// A model deliberately kept goes in PRESET_PINS with a reason and is reported as
// `pinned`. That exists because the first run of this audit flagged
// qwen3.7-flash in the clip lineup, where it is the $0.03/M floor of a price
// range the lineup is built to span — and a check that cries wolf on a decision
// already made is a check that gets ignored.
//
// A pin carries the date it was decided (`asOf`) and only holds against
// successors listed on or before that date. A model listed afterwards puts the
// slot back in the report with the pin shown next to it — the claude-opus-5 pin
// was written to keep Fable out and then hid claude-opus-5.5 for two weeks.
// (Fable is now excluded outright — see NEVER_SUGGEST — so no pin is needed.)
//
// It deliberately does NOT rewrite anything. Picking a lineup is an editorial
// act — CLIP_LINEUP spreads the hears/deaf axis and a ~40× price range on
// purpose, and a script that swapped in "whatever is newest" would flatten that
// on its first run. It prints what moved and a prompt to paste into Claude Code,
// which can read those constraints in the comments and honour them.

import fs from "node:fs";
import path from "node:path";

import { rankCatalog, versionFromModelId, isRouterAlias } from "@/lib/models";
import { normalizeChallengeType } from "@/lib/types";
import {
  PRESET_BUCKETS,
  PRESET_PINS,
  type PresetBucket,
} from "@/app/benchmarks/[slug]/challenges/[cSlug]/arena/arenaShared";

/**
 * The preset saved from the Arena UI, which overrides the constants per bucket.
 * Same file batch-run resolves for `"lineup": "preset"`.
 */
export const SAVED_PRESET_PATH = path.join(__dirname, "..", "data", "arena-preset.json");

/** The columns the audit needs — every caller selects exactly these. */
export const FRESHNESS_SELECT = {
  id: true,
  name: true,
  group: true,
  inputModalities: true,
  outputModalities: true,
  openrouterCreatedAt: true,
  availableOnOpenRouter: true,
  audioInVideo: true,
} as const;

/** The columns of OpenRouterModel this audit needs. */
export type FreshnessRow = {
  id: string;
  name: string;
  group: string | null;
  inputModalities: string; // JSON array, as stored
  outputModalities: string; // JSON array, as stored
  openrouterCreatedAt: Date;
  availableOnOpenRouter: boolean;
  /** "hears" | "deaf" | "unclear" | null — null is untested, not "no audio". */
  audioInVideo: string | null;
};

// ─── What a slot needs a model to be able to do ─────────────────────────────
//
// Expressed as capabilities rather than buckets because the judge slots don't
// fit the bucket vocabulary: the entrant bucket for a `tts` challenge is
// "emits audio", while its judge has to *listen* and write — opposite ends of
// the same challenge. Mirrors arenaCatalogQuery and judgeCatalogQuery.

export type Capability =
  | "text-out"
  | "image-in"
  | "video-in"
  | "audio-in"
  | "image-out"
  | "audio-out"
  | "video-out";

const BUCKET_CAPS: Record<PresetBucket, Capability[]> = {
  text: ["text-out"],
  vision: ["image-in", "text-out"],
  clip: ["video-in", "text-out"],
  image: ["image-out"],
  audio: ["audio-out"],
  video: ["video-out"],
};

/** What a judge for this challenge type has to be able to do. */
export function judgeCaps(challengeType: string): Capability[] {
  switch (normalizeChallengeType(challengeType)) {
    case "vision-image":
    case "vision-frame":
    case "image":
      return ["image-in", "text-out"];
    case "vision-clip":
      return ["video-in", "text-out"];
    case "tts":
      return ["audio-in", "text-out"];
    default:
      return ["text-out"];
  }
}

function can(row: FreshnessRow, cap: Capability): boolean {
  const inMod = parseList(row.inputModalities);
  const outMod = parseList(row.outputModalities);
  switch (cap) {
    case "text-out":
      return outMod.includes("text");
    case "image-in":
      return inMod.includes("image");
    case "video-in":
      return inMod.includes("video");
    case "audio-in":
      return inMod.includes("audio");
    case "image-out":
      return outMod.includes("image");
    case "audio-out":
      return outMod.includes("audio");
    case "video-out":
      return outMod.includes("video");
  }
}

function parseList(json: string): string[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

// ─── Slots ──────────────────────────────────────────────────────────────────

/** One place a model id is stored as a default, and what that place requires. */
export type Slot = {
  id: string;
  /** Shown in the report: "text/vision", "clip", "judge:vision-perception". */
  where: string;
  caps: Capability[];
  /** Only clip lineups care whether the model was audio-probed. */
  wantsAudioProbe?: boolean;
};

/** A stored judge, from Benchmark.reviewModel or Challenge.reviewModel. */
export type JudgeSlot = {
  /** Benchmark or challenge slug. */
  slug: string;
  modelId: string;
  /** Every challenge type this judge has to grade. */
  challengeTypes: string[];
};

// The queries that feed judgeSlotsFrom, defined here so the sync and the
// standalone check cannot ask for different shapes. Same pattern as
// FRESHNESS_SELECT above.
export const JUDGE_BENCHMARK_SELECT = {
  slug: true,
  reviewModel: true,
  challenges: { select: { type: true } },
} as const;

export const JUDGE_CHALLENGE_SELECT = { slug: true, reviewModel: true, type: true } as const;

/**
 * Every judge model stored in the DB. A benchmark-level judge grades everything
 * under it; a challenge-level one overrides it for that challenge only (see
 * resolveJudgeModel in lib/roundReview.ts). FALLBACK_JUDGE_MODEL is not here —
 * it is a constant in code, checked by reading it, not a row that drifts.
 */
export function judgeSlotsFrom(
  benchmarks: Array<{ slug: string; reviewModel: string | null; challenges: Array<{ type: string }> }>,
  challenges: Array<{ slug: string; reviewModel: string | null; type: string }>
): JudgeSlot[] {
  return [
    ...benchmarks
      .filter((b) => b.reviewModel)
      .map((b) => ({
        slug: b.slug,
        modelId: b.reviewModel!,
        challengeTypes: b.challenges.map((c) => c.type),
      })),
    ...challenges
      .filter((c) => c.reviewModel)
      .map((c) => ({ slug: c.slug, modelId: c.reviewModel!, challengeTypes: [c.type] })),
  ];
}

export function judgeSlots(judges: JudgeSlot[]): Slot[] {
  return judges.map((j) => {
    // A benchmark-level judge grades every challenge under it, so it must
    // satisfy the union of what those types demand — a benchmark holding both a
    // clip and an image challenge needs a judge that can take both.
    const caps = new Set<Capability>();
    for (const t of j.challengeTypes.length ? j.challengeTypes : ["text"]) {
      for (const c of judgeCaps(t)) caps.add(c);
    }
    return { id: j.modelId, where: `judge:${j.slug}`, caps: [...caps] };
  });
}

// ─── Identity helpers ───────────────────────────────────────────────────────

const vendorOf = (id: string) => (id.includes("/") ? id.slice(0, id.indexOf("/")) : id);

/**
 * The id with every version number collapsed to "#", so siblings across
 * generations compare equal: claude-opus-4.8 and claude-opus-5 are both
 * "anthropic/claude-opus-#", while qwen3.7-plus ("qwen#-plus") and qwen3.8-max
 * ("qwen#-max") are correctly NOT the same family. Runs like "2-1" collapse to a
 * single "#" so seed-2-1-turbo matches seed-2.0-turbo.
 */
export function familyKey(id: string): string {
  return id.toLowerCase().replace(/\d+(?:[.\-]\d+)*/g, "#");
}

/**
 * The product line an id belongs to: the vendor plus the first word of the model
 * name with its digits stripped. "google/gemini-3.7-flash" and
 * "google/gemma-4-31b-it" are both Google and both parse to a version number,
 * but they are separate lines with independent numbering — gemma-4 is not a
 * successor to gemini-3.7, it is a small open model carrying a bigger digit.
 * Version numbers only order *within* a line, so this is what gates comparing
 * them. "qwen/qwen3.7-flash" and "qwen/qwen3.8-max" collapse to "qwen/qwen",
 * which is the case the gate has to keep: a real generation bump seven days
 * apart, invisible to any date rule.
 */
export function productLine(id: string): string {
  const rest = id.includes("/") ? id.slice(id.indexOf("/") + 1) : id;
  const head = rest.toLowerCase().split("-")[0] ?? "";
  return `${vendorOf(id)}/${head.replace(/[\d.]+/g, "")}`;
}

/**
 * A model that could stand in for a stored default: live, capable of the slot's
 * job, and not a variant that would be wrong to record against. `:batch`
 * endpoints queue for hours and `:free` ones are rate-limited — both are the
 * same model by another door, and neither belongs in a lineup that is about to
 * be filmed. Router aliases are excluded for the reason rankCatalog already
 * sinks them: they hide which model actually answered.
 */
/**
 * Model families this audit never suggests, for any slot, whatever their listing
 * date. Not a pin: a pin dates itself and reopens when a newer model lists, and
 * that is how anthropic/claude-fable-5.2 came back as a suggestion to replace
 * claude-opus-5.5 on 2026-11-10. Fable costs several times Opus per token and
 * spends far more tokens reasoning (128k of thinking and $5.12 for one empty
 * escalator answer), so it is never a default — it is run only when named.
 */
const NEVER_SUGGEST: RegExp[] = [/^anthropic\/claude-fable/];

function isCandidate(row: FreshnessRow, caps: Capability[]): boolean {
  if (!row.availableOnOpenRouter) return false;
  if (NEVER_SUGGEST.some((re) => re.test(row.id))) return false;
  if (isRouterAlias(row)) return false;
  if (row.id.includes(":")) return false;
  return caps.every((c) => can(row, c));
}

// ─── Findings ───────────────────────────────────────────────────────────────

export type PresetStatus =
  | "current"
  | "pinned"
  | "superseded"
  | "outranked"
  | "retired"
  | "unknown";

export type Suggestion = { id: string; listedAt: string };

export type PresetFinding = {
  id: string;
  /** Every place this id is a default — "text/vision", "judge:coding", … */
  where: string[];
  status: PresetStatus;
  listedAt: string | null;
  suggestions: Suggestion[];
  /** Why it is pinned, when it is. */
  pinReason?: string;
  /** The pin's date, when a successor listed after it reopened the question. */
  pinOutdatedBy?: string;
  /**
   * Set on a clip-lineup model that has never been through `pnpm probe-audio`.
   * Not staleness — it is what upgrading a clip model *causes*: the lineup is
   * built to span models that hear the audio track and models that don't, and an
   * unprobed entry sits on neither side of that axis. It rides along here
   * because a swap is exactly when it becomes true and nobody would think to
   * look.
   */
  audioUnprobed?: boolean;
};

export type PresetAudit = {
  /** Where the live preselection came from — the saved file wins if it exists. */
  source: "constants" | "saved file";
  savedFilePath: string | null;
  findings: PresetFinding[];
  /** Needs a decision: retired, unknown, superseded or outranked. */
  stale: PresetFinding[];
  /** Clip-lineup models whose audio behaviour has never been probed. */
  needsProbe: PresetFinding[];
};

/**
 * How much later a same-vendor listing has to be before it counts as a later
 * generation rather than a sibling. OpenRouter lists a whole family on one day —
 * gpt-5.6-luna, -terra and -sol all arrived 2026-07-09 — and without this the
 * audit reports every member of a current family as outranked by the others,
 * which is noise that teaches you to skip the whole report.
 */
const SIBLING_WINDOW_DAYS = 30;

const STATUS_ORDER: PresetStatus[] = [
  "retired",
  "unknown",
  "superseded",
  "outranked",
  "pinned",
  "current",
];

/** What needs a decision. `pinned` and `current` do not. */
const isStale = (f: PresetFinding) => f.status !== "current" && f.status !== "pinned";

// ─── The audit ──────────────────────────────────────────────────────────────

export function auditPresets(
  rows: FreshnessRow[],
  opts: { savedPresetPath?: string; judges?: JudgeSlot[] } = {}
): PresetAudit {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const { lineups, source, savedFilePath } = resolveLineups(opts.savedPresetPath);

  const slots: Slot[] = [];
  for (const [bucket, ids] of Object.entries(lineups) as Array<[PresetBucket, string[]]>) {
    for (const id of ids ?? []) {
      slots.push({
        id,
        where: bucket,
        caps: BUCKET_CAPS[bucket],
        wantsAudioProbe: bucket === "clip",
      });
    }
  }
  slots.push(...judgeSlots(opts.judges ?? []));

  // One finding per id, carrying every place it is used, so the shared
  // text/vision lineup doesn't print twice — and so a model that is both an
  // entrant and a judge is one line, not two.
  const grouped = new Map<string, Slot[]>();
  for (const slot of slots) grouped.set(slot.id, [...(grouped.get(slot.id) ?? []), slot]);

  const findings: PresetFinding[] = [];
  for (const [id, idSlots] of grouped) {
    const row = byId.get(id);
    const listedAt = row ? iso(row.openrouterCreatedAt) : null;
    const pin = PRESET_PINS[id];
    const pinReason = pin?.reason;
    // A replacement has to work in EVERY slot this id fills — swapping the
    // text lineup must not break the vision one it shares.
    const caps = [...new Set(idSlots.flatMap((s) => s.caps))];
    const where = [...new Set(idSlots.map((s) => s.where))];

    let status: PresetStatus;
    let suggestions: Suggestion[];

    if (!row) {
      status = "unknown";
      suggestions = [];
    } else if (!row.availableOnOpenRouter) {
      status = "retired";
      suggestions = suggestFor(row, caps, rows, { requireNewer: false });
    } else {
      const successors = sameFamilyUpgrades(row, caps, rows);
      if (successors.length > 0) {
        status = "superseded";
        suggestions = successors;
      } else {
        suggestions = suggestFor(row, caps, rows, { requireNewer: true });
        status = suggestions.length > 0 ? "outranked" : "current";
      }
    }

    // A pin is a decision already made, so it silences the nag — but never for
    // `retired` or `unknown`, where the model cannot be run at all and no reason
    // written months ago can make it runnable, and never against a successor
    // listed after the pin was written: that model is not one the decision saw.
    let pinOutdatedBy: string | undefined;
    if (pin && (status === "superseded" || status === "outranked")) {
      const newer = suggestions.filter((s) => s.listedAt > pin.asOf);
      if (newer.length === 0) status = "pinned";
      else pinOutdatedBy = pin.asOf;
    }

    const audioUnprobed =
      idSlots.some((s) => s.wantsAudioProbe) && !!row?.availableOnOpenRouter && !row.audioInVideo;

    findings.push({
      id,
      where,
      status,
      listedAt,
      suggestions,
      ...(pinReason ? { pinReason } : {}),
      ...(pinOutdatedBy ? { pinOutdatedBy } : {}),
      ...(audioUnprobed ? { audioUnprobed: true } : {}),
    });
  }

  findings.sort(
    (a, b) =>
      STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.id.localeCompare(b.id)
  );
  return {
    source,
    savedFilePath,
    findings,
    stale: findings.filter(isStale),
    needsProbe: findings.filter((f) => f.audioUnprobed),
  };
}

/**
 * The saved preset file wins over the constants wherever it defines a bucket, so
 * it is what has to be audited. Auditing the constants while the Arena
 * preselects something else is the one way this check could lie.
 */
function resolveLineups(savedPath: string | undefined) {
  if (savedPath && fs.existsSync(savedPath)) {
    try {
      const saved = JSON.parse(fs.readFileSync(savedPath, "utf8")) as Record<string, unknown>;
      // The route stores { lineups, savedAt }; accept a bare map too.
      const raw = (
        saved.lineups && typeof saved.lineups === "object" ? saved.lineups : saved
      ) as Record<string, unknown>;
      const merged: Partial<Record<PresetBucket, string[]>> = { ...PRESET_BUCKETS };
      for (const [bucket, ids] of Object.entries(raw)) {
        if (Array.isArray(ids) && ids.every((i) => typeof i === "string")) {
          merged[bucket as PresetBucket] = ids as string[];
        }
      }
      return { lineups: merged, source: "saved file" as const, savedFilePath: savedPath };
    } catch {
      // A corrupt file is the Arena's problem to report, not this audit's — fall
      // back to the constants rather than crashing a sync over it.
    }
  }
  return {
    lineups: PRESET_BUCKETS as Partial<Record<PresetBucket, string[]>>,
    source: "constants" as const,
    savedFilePath: null,
  };
}

function sameFamilyUpgrades(
  row: FreshnessRow,
  caps: Capability[],
  rows: FreshnessRow[]
): Suggestion[] {
  const family = familyKey(row.id);
  const version = versionFromModelId(row.id);
  if (version === null) return [];
  return rows
    .filter((r) => isCandidate(r, caps))
    .filter((r) => familyKey(r.id) === family)
    .filter((r) => (versionFromModelId(r.id) ?? -Infinity) > version)
    .sort((a, b) => (versionFromModelId(b.id) ?? 0) - (versionFromModelId(a.id) ?? 0))
    .slice(0, 2)
    .map(toSuggestion);
}

/**
 * The vendor's current shelf for this slot, in the same order the model picker
 * would show it (rankCatalog: latest generation first). Capped at three — this
 * is a nudge to go and look, not a menu.
 *
 * With `requireNewer`, a candidate qualifies two ways, and it needs both routes
 * because each alone has a hole:
 *   • a higher version number *on the same product line* (qwen3.7-flash →
 *     qwen3.8-max, seven days apart, which no date rule would catch), gated by
 *     productLine so gemma-4 never counts as newer than gemini-3.7;
 *   • or listed more than SIBLING_WINDOW_DAYS later, for the lines whose naming
 *     defeats the version parser (seed-2-1-turbo parses as 2, not 2.1).
 */
function suggestFor(
  row: FreshnessRow,
  caps: Capability[],
  rows: FreshnessRow[],
  opts: { requireNewer: boolean }
): Suggestion[] {
  const vendor = vendorOf(row.id);
  const line = productLine(row.id);
  const version = versionFromModelId(row.id);
  const windowMs = SIBLING_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const candidates = rows
    .filter((r) => r.id !== row.id)
    .filter((r) => vendorOf(r.id) === vendor)
    .filter((r) => isCandidate(r, caps))
    .filter((r) => {
      if (!opts.requireNewer) return true;
      const newerOnLine =
        productLine(r.id) === line &&
        version !== null &&
        (versionFromModelId(r.id) ?? -Infinity) > version;
      const listedLater =
        r.openrouterCreatedAt.getTime() - row.openrouterCreatedAt.getTime() > windowMs;
      return newerOnLine || listedLater;
    });
  return rankCatalog(candidates).slice(0, 3).map(toSuggestion);
}

const toSuggestion = (r: FreshnessRow): Suggestion => ({
  id: r.id,
  listedAt: iso(r.openrouterCreatedAt),
});

const iso = (d: Date) => d.toISOString().slice(0, 10);

// ─── Reporting ──────────────────────────────────────────────────────────────

const LABEL: Record<PresetStatus, string> = {
  retired: "RETIRED   ",
  unknown: "NOT FOUND ",
  superseded: "SUPERSEDED",
  outranked: "outranked ",
  pinned: "pinned    ",
  current: "current   ",
};

/** The console block. Empty string when there is nothing to say. */
export function formatPresetAudit(audit: PresetAudit, opts: { verbose?: boolean } = {}): string {
  const show = opts.verbose
    ? audit.findings
    : audit.findings.filter((f) => isStale(f) || f.audioUnprobed);

  if (show.length === 0 && !opts.verbose) return "";

  const lines: string[] = [""];
  lines.push(
    audit.stale.length === 0
      ? `Default models (lineups: ${audit.source}): nothing behind the catalog — ` +
          `${audit.findings.length} checked.`
      : `⚠ Default models are behind the catalog (lineups: ${audit.source}).`
  );
  if (audit.savedFilePath) {
    lines.push(`  The saved lineup file wins over the constants: ${audit.savedFilePath}`);
  }
  lines.push("");
  for (const f of show) {
    const listed = f.listedAt ? ` listed ${f.listedAt}` : "";
    lines.push(`  ${LABEL[f.status]}  [${f.where.join(", ")}] ${f.id}${listed}`);
    if (f.pinReason) {
      lines.push(
        f.pinOutdatedBy
          ? `${" ".repeat(15)}· pinned ${f.pinOutdatedBy}, before the model below was listed: ${f.pinReason}`
          : `${" ".repeat(15)}· pinned: ${f.pinReason}`
      );
    }
    if (f.audioUnprobed) {
      lines.push(`${" ".repeat(15)}· audio in video never probed — run \`pnpm probe-audio\``);
    }
    for (const s of f.suggestions) {
      lines.push(`${" ".repeat(15)}→ ${s.id}  (listed ${s.listedAt})`);
    }
    if (isStale(f) && f.suggestions.length === 0) {
      lines.push(`${" ".repeat(15)}→ nothing from this vendor fits — pick a replacement by hand`);
    }
  }
  if (audit.stale.length > 0) {
    lines.push("");
    lines.push(promptBlock(audit));
  }
  return lines.join("\n");
}

/**
 * A prompt to paste into Claude Code. It carries the ids, where they live and
 * the constraints, because the whole point of not auto-editing is that the
 * replacement has to respect what each lineup was built to spread.
 */
export function promptBlock(audit: PresetAudit): string {
  const bar = "─".repeat(74);
  const rows = audit.stale.map((f) => {
    const to = f.suggestions.length
      ? f.suggestions.map((s) => s.id).join(" or ")
      : "(no obvious successor — choose one)";
    return `  - [${f.where.join(", ")}] ${f.id} — ${f.status} — candidate: ${to}`;
  });
  const hasJudge = audit.stale.some((f) => f.where.some((w) => w.startsWith("judge:")));

  return [
    bar,
    "Paste this into Claude Code to bring the default models forward:",
    bar,
    "",
    "Some of this project's default models are behind the catalog as of " +
      new Date().toISOString().slice(0, 10) +
      ":",
    ...rows,
    "",
    "Lineup entries (text/vision/clip/image/audio) live in PRESET_BUCKETS in",
    "src/app/benchmarks/[slug]/challenges/[cSlug]/arena/arenaShared.ts" +
      (audit.savedFilePath ? " and in data/arena-preset.json, which overrides it." : "."),
    ...(hasJudge
      ? [
          "judge:<slug> entries are Benchmark.reviewModel / Challenge.reviewModel rows",
          "in the DB — prisma/seed.ts holds the intended values, so check whether the",
          "row or the seed is the one that is behind before you change either.",
        ]
      : []),
    "",
    "Rules: verify every replacement against the synced OpenRouterModel table",
    "(available, right modalities for the slot, not a :batch or :free variant, not",
    "a ~router alias) before you write it. Keep each lineup's design intent — the",
    "comments above PRESET_LINEUP and CLIP_LINEUP say what they were built to",
    "spread (Western vs Chinese labs; for clips, the hears/deaf audio axis and a",
    "~40x price range), and a straight swap for whatever is newest will flatten",
    "that. Same number of models unless there is a reason. Where the newer model",
    "is the wrong call, keep the old one and add it to PRESET_PINS with the reason",
    "instead, so it stops being reported. Then run `pnpm check-presets` and show",
    "me the diff.",
    bar,
  ].join("\n");
}
