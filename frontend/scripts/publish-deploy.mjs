#!/usr/bin/env node
// Publish a filtered subset of the johanna-benchmarks frontend into a sibling
// "deploy-only" repo so Vercel only ever sees the code it needs to build the
// PUBLIC, READ-ONLY site.
//
// Two filtering layers:
//   1. PUBLISH_PATHS  — top-level allowlist. Anything not listed never reaches
//      the deploy repo, even if tracked (e.g. internal *.md handoff docs).
//   2. EXCLUDE_PATTERNS — regexes applied AFTER the allowlist, used here to
//      physically STRIP the admin/back-office API routes and admin-only pages.
//      This is defense-in-depth on top of the runtime adminGate() (src/lib/
//      adminGuard.ts) and AdminOnly UI gating: the admin endpoints don't even
//      exist in the deployed bundle.
//
// Within allowlisted dirs only git-TRACKED files are copied, so .gitignored
// content (.env*, dev.db, src/generated/prisma, .next) is excluded for free.
// The Prisma client is regenerated on Vercel by the `prisma generate` step in
// the build script.
//
// Usage from the frontend/ dir:
//   pnpm publish-deploy                          # dry-run is opt-in
//   pnpm publish-deploy -- --dry-run             # show what would publish
//   pnpm publish-deploy -- -m "manual notes"     # custom commit message
//   pnpm publish-deploy -- --deploy-repo PATH    # override location
//
// Env var alternative: DEPLOY_REPO_PATH=/some/path pnpm publish-deploy

import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { parseArgs } from "node:util";

// Source repo root for the app == the frontend/ dir (this script lives in
// frontend/scripts/). The deploy repo mirrors THIS directory at its root, so
// Vercel can build it without a "root directory" override.
const SOURCE_ROOT = resolve(import.meta.dirname, "..");

// Top-level allowlist. Anything not on this list is invisible to Vercel.
const PUBLISH_PATHS = [
  "src",
  "public",
  "prisma", // schema + migrations (dev.db is gitignored, so never copied)
  // NOTE: scripts/ is deliberately NOT shipped. sync-openrouter-models.ts used
  // to be allowlisted here as a "harmless utility", but it imports
  // ./lineup-changelog, which was never on the allowlist — so the deploy tree
  // had a dangling import and `next build` failed type-checking on Vercel.
  // Nothing under src/ imports it (it only runs locally via `pnpm db:sync-models`,
  // and it talks to OpenRouter), so the read-only deploy has no use for it.
  "next.config.ts",
  "next-env.d.ts",
  // Pins framework: nextjs. Without it a project created via `vercel project
  // add` has no framework preset and CLI deploys skip the build entirely,
  // publishing the tree as static files (every route 404s).
  "vercel.json",
  "tsconfig.json",
  "postcss.config.mjs",
  "eslint.config.mjs",
  "prisma.config.ts",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  ".gitignore",
];

// Applied to source-relative paths AFTER the allowlist. These strip the admin /
// write surface so it is physically absent from the public deploy. Note: route
// handlers and page segments are never imported by other modules, so removing
// these files cannot break the build. (A shared API file that keeps a GET a
// public page needs alongside an admin POST/PATCH/DELETE is NOT listed here;
// its admin methods are protected at runtime by adminGate().)
const EXCLUDE_PATTERNS = [
  // Standalone admin/back-office API routes (no public GET in these files).
  /^src\/app\/api\/admin\//,
  /^src\/app\/api\/uploads\//,
  /^src\/app\/api\/ingest\//,
  /^src\/app\/api\/runs\/manual\//,
  /^src\/app\/api\/runs\/stream\//,
  /^src\/app\/api\/runs\/\[id\]\/refine\//,
  /^src\/app\/api\/runs\/\[id\]\/resubmit\//,
  /^src\/app\/api\/headtohead\//,
  /^src\/app\/api\/challenges\/\[slug\]\/artifacts\//,
  /^src\/app\/api\/turns\//,
  /^src\/app\/api\/artifacts\//,
  /^src\/app\/api\/publish\//,
  // Admin-gated GETs: the Arena's on-demand reasoning fetch and the Round
  // Review history. No public page calls either.
  /^src\/app\/api\/runs\/\[id\]\/reasoning\//,
  /^src\/app\/api\/reviews\/history\//,
  // JSON APIs no public page reads (audit 2026-11-16, section C). Their GETs
  // answered anyone with whole tables (2.4 MB for /api/runs); their writes are
  // admin-gated. The public site's only API calls are /api/runs/:id/answer
  // (round and compare pages); the Nav's benchmark title now comes from the
  // root layout instead of /api/benchmarks/:slug.
  /^src\/app\/api\/runs\/route\.ts$/,
  /^src\/app\/api\/runs\/\[id\]\/route\.ts$/,
  /^src\/app\/api\/challenges\//,
  /^src\/app\/api\/benchmarks\//,
  /^src\/app\/api\/reviews\//,
  // Admin-only authoring pages.
  /^src\/app\/benchmarks\/\[slug\]\/challenges\/new\//,
  /^src\/app\/benchmarks\/\[slug\]\/challenges\/\[cSlug\]\/edit\//,
  /^src\/app\/benchmarks\/\[slug\]\/challenges\/\[cSlug\]\/add-result\//,
  // The arena ships since 2026-11-21: publicly it is a read-only view of one
  // published round (ArenaView `readOnly`; arena/page.tsx explains the caching).
  // Every endpoint its admin controls call is stripped above, so a control
  // that slipped through would be a dead button. Still stripped from it:
  // - history/: admin-only, and it reads 500 runs' full responses per visit;
  //   the public "all rounds" list is the challenge page's Rounds section.
  // - loading.tsx: a loading boundary streams a 200 before notFound() runs,
  //   which makes a missing round a soft 404 (DEPLOY_DETAILS.md, "Caching").
  //   Locally the admin arena keeps its spinner.
  // - the feature doc, which is notes for whoever edits the arena.
  /^src\/app\/benchmarks\/\[slug\]\/challenges\/\[cSlug\]\/arena\/history\//,
  /^src\/app\/benchmarks\/\[slug\]\/challenges\/\[cSlug\]\/arena\/loading\.tsx$/,
  /^src\/app\/benchmarks\/\[slug\]\/challenges\/\[cSlug\]\/arena\/[^/]+\.md$/,
  // Admin-only recording/curation surfaces (also 404 at runtime via
  // isAdminMode(); stripping them is defense in depth).
  /^src\/app\/benchmarks\/\[slug\]\/challenges\/\[cSlug\]\/headtohead\//,
  /^src\/app\/benchmarks\/\[slug\]\/challenges\/\[cSlug\]\/takes\//,
  /^src\/app\/models\/lineup\//,
  /^src\/app\/publish\//,
  // Agent runs: starts local processes and opens terminals; meaningless off
  // the recording machine. The API side is under api/admin/, stripped above.
  /^src\/app\/agentic\//,
  // The Round Review presentation deck. Admin-only at runtime like the rest of
  // this group, and stripped for the same reason — but note it is the one here
  // that has a real public future: a review already has a publishing rule
  // (design doc §4 — publish only when the challenge and every run in the
  // session are public). Making this route public means applying that rule
  // inside the page and then removing this line, not just removing this line.
  /^src\/app\/review\//,
  // The list of recent reviews; every row links into the stripped deck above.
  /^src\/app\/reviews\//,
  // Brand/icon authoring tooling: generator scripts, the master sources and
  // every rejected logo candidate. Already outside PUBLISH_PATHS, but stated
  // explicitly so it survives anyone widening the allowlist later — [account]
  // shipped its rejected candidates to Vercel exactly that way.
  /^_admin\//,
  // Windows Zone.Identifier cruft.
  /:Zone\.Identifier$/,
];

// pnpm forwards the `--` separator itself, so the documented
// `pnpm publish-deploy -- --dry-run` arrives here as ["--", "--dry-run"] and
// parseArgs rejects it. Drop a leading separator so both forms behave alike.
//
// Do NOT "fix" this with allowPositionals instead: parseArgs treats everything
// after `--` as a positional, so --dry-run would be parsed as a bare argument,
// silently ignored, and this script would publish and push for real.
const rawArgs = process.argv.slice(2);
const { values } = parseArgs({
  args: rawArgs[0] === "--" ? rawArgs.slice(1) : rawArgs,
  options: {
    "deploy-repo": { type: "string" },
    message: { type: "string", short: "m" },
    "skip-clean-check": { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
  },
});

const deployRepo = resolve(
  values["deploy-repo"] ??
    process.env.DEPLOY_REPO_PATH ??
    join(SOURCE_ROOT, "..", "..", "johanna-benchmarks-deploy")
);

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", ...opts });
  if (r.status !== 0) {
    const err = (r.stderr || r.stdout || "").trim();
    throw new Error(`Command failed: ${cmd} ${args.join(" ")}\n${err}`);
  }
  return (r.stdout ?? "").trim();
}

const gitSrc = (...args) => run("git", args, { cwd: SOURCE_ROOT });
const gitDeploy = (...args) => run("git", args, { cwd: deployRepo });

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

// --- Sanity checks -------------------------------------------------------

if (!existsSync(join(deployRepo, ".git"))) {
  fail(
    `Deploy repo not found at ${deployRepo}.\n` +
      "Set up steps:\n" +
      "  1. Create an empty repo on the Vercel-only GitHub account named\n" +
      "     johanna-benchmarks-deploy (initialize with a README so 'main' exists).\n" +
      "  2. Clone it locally as a sibling of the johanna-benchmarks repo, e.g.:\n" +
      `     git clone <vercel-account>/johanna-benchmarks-deploy.git ${deployRepo}\n` +
      "  3. In the Vercel dashboard, import that repo into a new project.\n" +
      "  4. Re-run this script."
  );
}

if (!values["skip-clean-check"]) {
  const dirty = gitSrc("status", "--porcelain");
  if (dirty) {
    fail(
      "Source repo has uncommitted changes:\n" +
        dirty +
        "\n\nCommit or stash first, or pass --skip-clean-check to publish anyway."
    );
  }
}

const sourceSha = gitSrc("rev-parse", "HEAD");
const sourceShortSha = gitSrc("rev-parse", "--short", "HEAD");
const sourceBranch = gitSrc("rev-parse", "--abbrev-ref", "HEAD");

console.log(`Source:      ${sourceBranch} @ ${sourceShortSha} (frontend/)`);
console.log(`Deploy repo: ${deployRepo}`);

const deployBranch = gitDeploy("rev-parse", "--abbrev-ref", "HEAD");
if (deployBranch !== "main") {
  fail(`Deploy repo is on branch '${deployBranch}', expected 'main'.`);
}

// --- Compute file list ---------------------------------------------------
// git ls-files run with cwd=SOURCE_ROOT (frontend/) lists tracked files
// relative to that dir, so paths are already app-root-relative (e.g.
// "src/app/...") even though the git repo root is the parent johanna-benchmarks/.
const tracked = gitSrc("ls-files").split("\n").filter(Boolean);

const isPublishable = (file) =>
  PUBLISH_PATHS.some((p) => file === p || file.startsWith(p + "/"));

const isExcluded = (file) => EXCLUDE_PATTERNS.some((re) => re.test(file));

const includedByAllowlist = tracked.filter(isPublishable);
const filesToPublish = includedByAllowlist.filter((f) => !isExcluded(f));
const excluded = includedByAllowlist.filter(isExcluded);

console.log(
  `Publishing ${filesToPublish.length} files across ${PUBLISH_PATHS.length} allowlisted paths ` +
    `(${excluded.length} stripped by EXCLUDE_PATTERNS — admin routes/pages).`
);

// --- Dangling imports ----------------------------------------------------
// A shipped file that imports a stripped (or untracked) one builds locally and
// fails `next build` on Vercel, type-checking included, after the push. This
// has happened twice: sync-openrouter-models -> lineup-changelog, and on
// 2026-11-13 lib/recentRoundReviews -> review/[id]/deckTheme and
// lib/imageRunHistory -> arena/arenaShared. Checked here, before anything is
// copied, and on --dry-run too. src/generated/ is exempt: `pnpm build` runs
// prisma generate first.
{
  const shipped = new Set(filesToPublish);
  const exts = ["", ".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx"];
  const importRe =
    /(?:import|export)[^"']*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
  const dangling = [];
  for (const f of filesToPublish) {
    if (!/\.(tsx?|mjs|js)$/.test(f) || f.startsWith("src/generated/")) continue;
    const text = readFileSync(join(SOURCE_ROOT, f), "utf8");
    for (const m of text.matchAll(importRe)) {
      const spec = m[1] ?? m[2];
      let base;
      if (spec.startsWith("@/")) base = "src/" + spec.slice(2);
      else if (spec.startsWith(".")) base = posix.join(posix.dirname(f), spec);
      else continue;
      if (base.startsWith("src/generated/")) continue;
      const hit = exts.map((e) => base + e).find((p) => existsSync(join(SOURCE_ROOT, p)));
      if (hit && !shipped.has(hit)) dangling.push(`  ${f} -> ${hit}`);
    }
  }
  if (dangling.length) {
    fail(
      "Shipped files import files the deploy does not contain (stripped or untracked).\n" +
        "Vercel's build would fail. Move the shared code into src/lib, or strip the importer too:\n" +
        dangling.join("\n")
    );
  }
}

if (values["dry-run"]) {
  console.log("\n--dry-run, not modifying anything.\n");
  console.log("Files that WOULD be published:");
  for (const f of filesToPublish) console.log("  " + f);
  if (excluded.length) {
    console.log("\nFiles STRIPPED by EXCLUDE_PATTERNS (admin surface, not published):");
    for (const f of excluded) console.log("  " + f);
  }
  process.exit(0);
}

// Sync the deploy repo to its remote. This lives below the --dry-run exit on
// purpose: the file list is computed entirely from the SOURCE repo, so a dry
// run has no reason to touch the deploy tree — and it printed "not modifying
// anything" a moment ago.
gitDeploy("fetch", "origin", "main");
gitDeploy("reset", "--hard", "origin/main");

// --- Wipe deploy working tree (preserve .git/) ---------------------------

for (const entry of readdirSync(deployRepo)) {
  if (entry === ".git") continue;
  rmSync(join(deployRepo, entry), { recursive: true, force: true });
}

// --- Copy files in -------------------------------------------------------

for (const rel of filesToPublish) {
  const src = join(SOURCE_ROOT, rel);
  const dst = join(deployRepo, rel);
  mkdirSync(dirname(dst), { recursive: true });
  copyFileSync(src, dst);
}

// --- Stage, commit, push -------------------------------------------------

gitDeploy("add", "-A");
const pending = gitDeploy("status", "--porcelain");
if (!pending) {
  console.log("No changes to publish — deploy repo already matches source.");
  process.exit(0);
}

const message =
  values.message ??
  `Publish from source @ ${sourceShortSha}\n\nSource SHA: ${sourceSha}\nSource branch: ${sourceBranch}`;

gitDeploy("commit", "-m", message);
gitDeploy("push", "origin", "main");

console.log(`\nPushed to deploy repo. Vercel will pick it up shortly.`);
