// Create (and re-sync) challenges from a checked-in definition file.
//
//   pnpm create-challenges challenge-defs/clip-probes.json [--dry-run] [--update]
//
// Why this exists: authoring a challenge through the /new form is fine for one,
// but a set of them — a themed batch built for a single recording — wants to
// live in git next to the code, where the prompts can be diffed and a bad edit
// can be reverted. The prompt is the whole experiment; treating it as
// disposable UI state is how you end up unable to say what a past run was
// actually asked.
//
// Talks to Prisma directly rather than to POST /api/challenges, matching the
// other scripts here (sync-openrouter-models, seed-script-models) so it works
// with no dev server running. The one piece of route logic it deliberately
// mirrors is the initial 1.0 ChallengeVersion snapshot — see the comment on
// createOne. If POST /api/challenges changes how it seeds versions, change it
// here too.
//
// Safe to re-run: an existing slug is left alone and reported, unless --update
// is passed. Nothing is ever deleted.

import path from "path";
import fs from "fs/promises";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { slugify, uniqueSlug } from "../src/lib/slug";
import { MAX_TOKENS_CEILING, MIN_MAX_TOKENS } from "../src/lib/tokenBudget";
import { REASONING_EFFORTS, isReasoningEffort } from "../src/lib/reasoningEffort";

// ─── Definition file shape ──────────────────────────────────────────────────
//
// {
//   "benchmark": "vision-perception",        // slug, resolved to an id
//   "defaults": { …any challenge field… },   // merged under every entry
//   "challenges": [
//     { "slug": "count-the-cuts", "title": "…", "description": "…",
//       "promptFile": "prompts/count-the-cuts.md", "details": "…" }
//   ]
// }
//
// `promptFile` is relative to the definition file, so a defs file and its
// prompts move together. `openingPrompt` inline is accepted too, for short ones.

type ChallengeDef = {
  slug?: string;
  title: string;
  description: string;
  details?: string | null;
  /**
   * Ground truth for the Round Review judge. Never published — see the field's
   * comment in schema.prisma. Prefer `judgeNotesFile` for anything long.
   */
  judgeNotes?: string | null;
  /** Path to a markdown file holding judgeNotes, relative to the defs file. */
  judgeNotesFile?: string;
  type?: string;
  category?: string | null;
  mode?: string;
  chainMode?: string;
  openingPrompt?: string;
  promptFile?: string;
  scoringMethod?: string;
  maxScore?: number;
  maxTurns?: number;
  /**
   * Output ceiling per answer, and for the Round Review judge's reply. Null/absent
   * means the app default (8,000), which is wrong for anything that asks for a big
   * structured answer — reasoning tokens come out of the same allowance and are
   * spent first. See challenge-defs/AUTHORING_CHALLENGES.md.
   */
  defaultMaxTokens?: number | null;
  reviewMaxTokens?: number | null;
  /**
   * How hard the models are asked to think on this challenge — one of
   * lib/reasoningEffort.ts' rungs. Null/absent sends no `reasoning` field, so
   * each provider's own default applies (what every run did before the field
   * existed). Raising it raises reasoning tokens, which are spent from
   * defaultMaxTokens first — set the two together.
   */
  defaultReasoningEffort?: string | null;
  /**
   * The Round Review judge's own rung — a separate decision from the entrants'
   * above, because the judge is the instrument rather than one of the models
   * being measured. Spent from reviewMaxTokens, first.
   */
  reviewReasoningEffort?: string | null;
  visibility?: string;
  /**
   * Challenge.keepPrivate: never published, whatever visibility says. A def
   * that sets it cannot also set visibility "public".
   */
  keepPrivate?: boolean;
  tags?: string[];
  /** Required by --update when the prompt text has actually changed. */
  changeNote?: string;
  /**
   * Which counter a changed prompt bumps under --update. Minor by default (a
   * refinement); "major" for a reworked task — a different batch, a dropped
   * requirement — where old runs are no longer answering the same question and
   * should not be averaged in with the new ones.
   */
  versionBump?: "major" | "minor";
};

type DefsFile = {
  benchmark: string;
  defaults?: Partial<ChallengeDef>;
  challenges: ChallengeDef[];
};

function normalizePrompt(text: string): string {
  return text.replace(/\r\n/g, "\n").trim();
}

const MODES = ["automatic", "manual", "both"];
const CHAIN_MODES = ["single", "chat", "sampler", "composite"];
const VISIBILITIES = ["public", "private"];

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

// Validate before touching the database, so a typo in entry 6 of 7 doesn't
// leave five challenges created and the batch half-applied.
function validate(def: ChallengeDef, index: number): void {
  const where = `challenges[${index}] (${def.title || def.slug || "untitled"})`;
  if (!def.title?.trim()) fail(`${where}: title is required`);
  if (!def.description?.trim()) fail(`${where}: description is required`);

  const mode = def.mode ?? "automatic";
  if (!MODES.includes(mode)) fail(`${where}: mode must be ${MODES.join("|")}`);
  if (mode !== "manual" && !def.openingPrompt?.trim()) {
    fail(`${where}: openingPrompt (or promptFile) is required unless mode is "manual"`);
  }

  const chainMode = def.chainMode ?? "single";
  if (!CHAIN_MODES.includes(chainMode)) {
    fail(`${where}: chainMode must be ${CHAIN_MODES.join("|")}`);
  }
  if (def.visibility && !VISIBILITIES.includes(def.visibility)) {
    fail(`${where}: visibility must be ${VISIBILITIES.join("|")}`);
  }
  if (def.keepPrivate !== undefined && typeof def.keepPrivate !== "boolean") {
    fail(`${where}: keepPrivate must be true or false`);
  }
  if (def.keepPrivate && def.visibility === "public") {
    fail(`${where}: keepPrivate challenges cannot be visibility "public"`);
  }
  if (def.versionBump && !["major", "minor"].includes(def.versionBump)) {
    fail(`${where}: versionBump must be major|minor`);
  }
  for (const field of ["defaultMaxTokens", "reviewMaxTokens"] as const) {
    const value = def[field];
    if (value === undefined || value === null) continue;
    if (!Number.isInteger(value) || value < MIN_MAX_TOKENS || value > MAX_TOKENS_CEILING) {
      fail(`${where}: ${field} must be an integer ${MIN_MAX_TOKENS}–${MAX_TOKENS_CEILING}`);
    }
  }
  for (const field of ["defaultReasoningEffort", "reviewReasoningEffort"] as const) {
    const value = def[field];
    if (value === undefined || value === null) continue;
    if (!isReasoningEffort(value)) {
      fail(`${where}: ${field} must be one of ${REASONING_EFFORTS.join("|")}`);
    }
  }
}

// Resolve promptFile → openingPrompt. Done up front for every entry so a
// missing prompt file is caught before anything is written.
//
// CRLF is normalised away because this repo is cloned on Windows with
// core.autocrlf on: the same prompt file is LF in git and CRLF in the working
// tree. Comparing the raw bytes against the LF text in the database would make
// --update see a "changed" prompt on a fresh checkout and bump every version
// for nothing. Line endings are not part of the experiment.
async function loadPrompts(defs: ChallengeDef[], baseDir: string): Promise<void> {
  for (const def of defs) {
    if (!def.promptFile) continue;
    if (def.openingPrompt) {
      fail(`${def.slug ?? def.title}: set either openingPrompt or promptFile, not both`);
    }
    const file = path.resolve(baseDir, def.promptFile);
    try {
      def.openingPrompt = (await fs.readFile(file, "utf8")).replace(/\r\n/g, "\n").trim();
    } catch {
      fail(`${def.slug ?? def.title}: cannot read promptFile ${file}`);
    }
    if (!def.openingPrompt) fail(`${def.slug ?? def.title}: promptFile ${file} is empty`);
  }

  // Same treatment for the judge's answer key. It lives in its own file for the
  // same reason a prompt does — an answer key is a document, and a 12,000-char
  // string inside a JSON array is unreadable and unreviewable in a diff.
  for (const def of defs) {
    if (!def.judgeNotesFile) continue;
    if (def.judgeNotes) {
      fail(`${def.slug ?? def.title}: set either judgeNotes or judgeNotesFile, not both`);
    }
    const file = path.resolve(baseDir, def.judgeNotesFile);
    try {
      def.judgeNotes = (await fs.readFile(file, "utf8")).replace(/\r\n/g, "\n").trim();
    } catch {
      fail(`${def.slug ?? def.title}: cannot read judgeNotesFile ${file}`);
    }
    if (!def.judgeNotes) fail(`${def.slug ?? def.title}: judgeNotesFile ${file} is empty`);
  }
}

type Prisma = PrismaClient;

async function tagConnections(prisma: Prisma, names: string[]) {
  return Promise.all(
    names.map(async (name) => {
      const tag = await prisma.tag.upsert({ where: { name }, update: {}, create: { name } });
      return { tagId: tag.id };
    })
  );
}

// Mirrors POST /api/challenges: a fresh challenge gets a 1.0 ChallengeVersion
// snapshot so there is always a stable handle for "the prompt as authored",
// even before any run exists.
async function createOne(prisma: Prisma, def: ChallengeDef, benchmarkId: string) {
  const chainMode = def.chainMode ?? "single";
  const defaultMaxTurns = chainMode === "single" ? 1 : chainMode === "chat" ? 5 : 50;

  const slugTaken = async (candidate: string) =>
    (await prisma.challenge.count({ where: { slug: candidate } })) > 0;
  const slug = await uniqueSlug(slugify(def.slug || def.title), slugTaken);

  const tags = def.tags?.length ? await tagConnections(prisma, def.tags) : null;

  return prisma.challenge.create({
    data: {
      title: def.title,
      slug,
      benchmarkId,
      description: def.description,
      details: def.details ?? null,
      judgeNotes: def.judgeNotes ?? null,
      type: def.type ?? "text",
      category: def.category ?? null,
      mode: def.mode ?? "automatic",
      chainMode,
      openingPrompt: def.openingPrompt ?? null,
      scoringMethod: def.scoringMethod ?? "numeric",
      maxScore: def.maxScore ?? 100,
      maxTurns: def.maxTurns ?? defaultMaxTurns,
      defaultMaxTokens: def.defaultMaxTokens ?? null,
      reviewMaxTokens: def.reviewMaxTokens ?? null,
      defaultReasoningEffort: def.defaultReasoningEffort ?? null,
      reviewReasoningEffort: def.reviewReasoningEffort ?? null,
      visibility: def.keepPrivate ? "private" : (def.visibility ?? "public"),
      keepPrivate: def.keepPrivate ?? false,
      versions: {
        create: {
          majorVersion: 1,
          minorVersion: 0,
          openingPrompt: def.openingPrompt ?? "",
          changeNote: "Initial version",
        },
      },
      ...(tags ? { tags: { create: tags } } : {}),
    },
  });
}

// --update path. Mirrors PATCH /api/challenges/:slug: metadata overwrites in
// place, but a changed openingPrompt bumps the version and writes a snapshot, and
// refuses to proceed without a changeNote. A run's prompt must always be
// recoverable from its version row.
//
// `versionBump: "major"` exists because a defs file is where a *reworked* task
// gets written, and until it did, the only bump this script could make was minor.
// A prompt that goes from fifty rows to twenty-five is not a refinement of the old
// one — averaging v1 and v2 results would compare answers to two different
// questions — and the version numbers are what stop that happening.
async function updateOne(prisma: Prisma, def: ChallengeDef, slug: string) {
  const existing = await prisma.challenge.findUnique({
    where: { slug },
    select: { id: true, openingPrompt: true, majorVersion: true, minorVersion: true },
  });
  if (!existing) fail(`${slug}: vanished between lookup and update`);

  const promptChanged =
    def.openingPrompt !== undefined &&
    normalizePrompt(def.openingPrompt) !== normalizePrompt(existing.openingPrompt ?? "");
  if (promptChanged && !def.changeNote?.trim()) {
    fail(`${slug}: prompt changed — add a "changeNote" to this entry before --update`);
  }

  const major = def.versionBump === "major";
  const nextMajor = promptChanged && major ? existing.majorVersion + 1 : existing.majorVersion;
  const nextMinor = promptChanged ? (major ? 0 : existing.minorVersion + 1) : existing.minorVersion;
  const tags = def.tags?.length ? await tagConnections(prisma, def.tags) : null;

  await prisma.$transaction(async (tx) => {
    if (promptChanged) {
      await tx.challengeVersion.create({
        data: {
          challengeId: existing.id,
          majorVersion: nextMajor,
          minorVersion: nextMinor,
          openingPrompt: def.openingPrompt ?? "",
          changeNote: def.changeNote!.trim(),
        },
      });
    }
    await tx.challenge.update({
      where: { slug },
      data: {
        title: def.title,
        description: def.description,
        ...(def.details !== undefined ? { details: def.details } : {}),
        ...(def.judgeNotes !== undefined ? { judgeNotes: def.judgeNotes } : {}),
        ...(def.type !== undefined ? { type: def.type } : {}),
        ...(def.category !== undefined ? { category: def.category } : {}),
        ...(def.mode !== undefined ? { mode: def.mode } : {}),
        ...(def.chainMode !== undefined ? { chainMode: def.chainMode } : {}),
        ...(def.scoringMethod !== undefined ? { scoringMethod: def.scoringMethod } : {}),
        ...(def.maxScore !== undefined ? { maxScore: def.maxScore } : {}),
        ...(def.maxTurns !== undefined ? { maxTurns: def.maxTurns } : {}),
        ...(def.defaultMaxTokens !== undefined
          ? { defaultMaxTokens: def.defaultMaxTokens }
          : {}),
        ...(def.reviewMaxTokens !== undefined ? { reviewMaxTokens: def.reviewMaxTokens } : {}),
        ...(def.defaultReasoningEffort !== undefined
          ? { defaultReasoningEffort: def.defaultReasoningEffort }
          : {}),
        ...(def.reviewReasoningEffort !== undefined
          ? { reviewReasoningEffort: def.reviewReasoningEffort }
          : {}),
        ...(def.visibility !== undefined ? { visibility: def.visibility } : {}),
        ...(def.keepPrivate !== undefined ? { keepPrivate: def.keepPrivate } : {}),
        ...(def.keepPrivate ? { visibility: "private" } : {}),
        ...(promptChanged
          ? {
              openingPrompt: def.openingPrompt,
              majorVersion: nextMajor,
              minorVersion: nextMinor,
            }
          : {}),
        ...(tags ? { tags: { deleteMany: {}, create: tags } } : {}),
      },
    });
  });

  return { promptChanged, version: `${nextMajor}.${nextMinor}` };
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const update = args.includes("--update");
  const defsPath = args.find((a) => !a.startsWith("--"));
  if (!defsPath) {
    fail("usage: pnpm create-challenges <defs.json> [--dry-run] [--update]");
  }

  const resolved = path.resolve(process.cwd(), defsPath);
  let defsFile: DefsFile;
  try {
    defsFile = JSON.parse(await fs.readFile(resolved, "utf8"));
  } catch (err) {
    fail(`cannot read ${resolved}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!defsFile.benchmark) fail(`${resolved}: "benchmark" (a benchmark slug) is required`);
  if (!Array.isArray(defsFile.challenges) || defsFile.challenges.length === 0) {
    fail(`${resolved}: "challenges" must be a non-empty array`);
  }

  const defs = defsFile.challenges.map((c) => ({ ...(defsFile.defaults ?? {}), ...c }));
  await loadPrompts(defs, path.dirname(resolved));
  defs.forEach(validate);

  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  const benchmark = await prisma.benchmark.findUnique({
    where: { slug: defsFile.benchmark },
    select: { id: true, title: true },
  });
  if (!benchmark) fail(`no benchmark with slug "${defsFile.benchmark}"`);

  console.log(
    `${dryRun ? "[dry run] " : ""}${defs.length} challenge(s) → ${benchmark.title}` +
      `${update ? " (--update: existing rows will be re-synced)" : ""}\n`
  );

  for (const def of defs) {
    const slug = slugify(def.slug || def.title);
    const existing = await prisma.challenge.findUnique({
      where: { slug },
      select: { slug: true, majorVersion: true, minorVersion: true },
    });

    if (existing && !update) {
      console.log(`  = ${slug} — already exists (v${existing.majorVersion}.${existing.minorVersion}), skipped`);
      continue;
    }
    if (dryRun) {
      console.log(`  ${existing ? "~" : "+"} ${slug} — would ${existing ? "update" : "create"}`);
      continue;
    }
    if (existing) {
      const { promptChanged, version } = await updateOne(prisma, def, slug);
      console.log(`  ~ ${slug} — updated${promptChanged ? `, prompt bumped to v${version}` : " (metadata only)"}`);
    } else {
      const created = await createOne(prisma, def, benchmark.id);
      console.log(`  + ${slug} — created v1.0 (${created.visibility})`);
    }
  }

  if (dryRun) console.log("\nNothing written — drop --dry-run to apply.");
  await prisma.$disconnect();
}

main();
