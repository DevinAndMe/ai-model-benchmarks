# Johanna Benchmarks — Project Documentation

A self-hosted LLM benchmarking platform built for **making YouTube videos and
livestreams that compare AI models**. You author challenges, run them against
many models via OpenRouter (or record manual sessions with ChatGPT/Claude/etc.),
score the results by hand, and publish a curated, read-only snapshot to a
public site.

> ⚠️ **Before writing any framework-level code, read `AGENTS.md`.** This repo
> runs a *modified* build of Next.js whose APIs and conventions may differ from
> what you remember — consult `frontend/node_modules/next/dist/docs/` first.

---

## 1. Repository layout

```
johanna-benchmarks/                  (private source repo)
├── frontend/                        ← the Next.js app (everything lives here)
│   ├── src/app/                     App Router pages + API routes
│   ├── src/components/              Shared UI components
│   ├── src/lib/                     DB, OpenRouter, S3, scoring, helpers
│   ├── src/generated/prisma/        Generated Prisma client (gitignored)
│   ├── prisma/                     schema.prisma, migrations/, seed.ts
│   ├── scripts/                     sync/publish/deploy tooling
│   ├── challenge-defs/              checked-in challenge definitions + prompts (§10a)
│   ├── openrouter-model-lineup-changes/   generated model-changelog markdowns
│   ├── data/                        local dev preferences (arena-preset.json, gitignored)
│   ├── .env                         local secrets (gitignored)
│   └── dev.db                       local SQLite authoring DB (gitignored)
├── aws/                             SAM templates (S3 assets bucket, future API)
├── *.md                             design docs & handoffs (never deployed)
└── DOCUMENTATION.md                 this file
```

**Documentation map** (the other in-repo docs and when to read them):

| Doc | Read when… |
|---|---|
| `AGENTS.md` / `CLAUDE.md` | always — modified-Next.js warning |
| `docs/DEPLOY_DETAILS.md` | deploying, publishing snapshots, env vars, safety model |
| `docs/ABOUT_SCORING_AND_COMPARING_MODELS.md` | touching scoring, leaderboards, comparisons |
| `frontend/src/app/.../arena/ARENA_FEATURE_DOCUMENTATION.md` | modifying the Arena (keep it updated!) |
| `frontend/src/app/.../arena/ARENA_FEATURE_DOCUMENTATION.md` §9–§10 | **before adding a model to rounds that already ran**, and any time a column comes back empty — the extend runbook (the `completed`-but-blank column that blocks it, version-pin refusals, parity with what the round actually ran at) and the reasoning-token budget that produces the empty column in the first place |
| `frontend/challenge-defs/AUTHORING_CHALLENGES.md` | **before adding any challenge** — the pre-flight list, starting with the token budget |
| `docs/PRISMA_DB_TROUBLESHOOTING.md` | a script dies on a database error rather than on its own work — locks, `SQLITE_BUSY` behind a misleading Prisma message, the 30-second read-vs-write diagnostic, and the backup rule before any destructive change |
| `docs/design/20260801_CHINESE_IMAGE_MODELS_AND_SCRIPT_BACKED_PROVIDERS.md` | script-backed (`script/…`) providers; why they exist and what's deliberate |
| `docs/design/20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md` | the Round Review: an LLM judge over a whole fan-out (**phase 1 built**) + a paged slideshow for streaming (phases 2–4 planned) |
| `docs/design/20261005_AGENTIC_CODING_RUNS.md` | agent runs: multi-turn OpenCode sessions in identical repo copies, set up / collected / judged / ingested from `/agentic` (§6b) |
| `docs/design/20260816_THE_JUDGE_THAT_RANKED_ITSELF.md` | **before configuring any judge** — the measured case where a judge competing in its own round, with no answer key, ranked itself first for the round's worst answer. Why `Challenge.judgeNotes` exists and why the judge must not be an entrant |
| `20260619_*.md` (car identification) | vision/car-ID challenge context |
| `docs/design/20260528_NEW_ANALYSIS_CLAUDE.md` | history/backlog context |
| `docs/RETRIEVE_ALL_OPENROUTER_MODELS.md`, `docs/EXPANDING_TO_ALLOW_MORE_MANUAL_CHALLENGES.md`, `20260428_*` | historical; partially outdated |

> Deleted 2026-08-03: `HANDOFF.md`, `HANDOFF_ERROR.md`, `20260529_LEFTTODO.md`.
> The first described a repo layout two restructures out of date and a "migration
> blocker" that hasn't existed since April; the other two were pasted chat
> transcripts. Nothing in them was still true. Don't recreate that genre — put
> durable facts here or in a dated feature doc.

## 2. Tech stack

- **Next.js 16** (App Router, React 19, TypeScript) — *modified build, see above*
- **Tailwind CSS 4** — dark, zinc-based palette throughout
- **Prisma 7** with `@prisma/adapter-libsql` — SQLite locally, Turso (libSQL) in prod.
  Prisma 7 notes: no `url` in the schema `datasource` (it lives in
  `prisma.config.ts`); `PrismaClient` requires an adapter; import from
  `@/generated/prisma/client`.
- **OpenAI SDK** pointed at **OpenRouter** (`src/lib/openrouter.ts`)
- **AWS S3** for artifact media (browser multipart uploads + server-side stores)
- `lucide-react` icons, `react-markdown` + `remark-gfm`
- Package manager: **pnpm**, run everything from `frontend/`

## 3. Core concepts & data model

Schema: `frontend/prisma/schema.prisma`. All "enums" are plain strings (SQLite);
JSON-typed data is stored as JSON **strings** and parsed at the edges
(`src/lib/models.ts` for the model catalog, `parseMeta` in components).

```
Benchmark 1─* Challenge 1─* Run 1─* Turn 1─* Artifact
                │              │
                1─* ChallengeVersion (Run → the version it ran against)
                ├─* Artifact (challenge "goal media")        Tag *─* Challenge/Run
                └─* HeadToHeadVote (→ runA, runB)
OpenRouterModel  (standalone cached catalog; Run.model is a free string, NOT a FK)
```

- **Benchmark** — a themed bundle of challenges (e.g. "Vision Perception").
  Has `slug`, `color` for UI badges, and `sortOrder` (Int, default 0) for the
  homepage card order — ascending, ties broken alphabetically by title, so a
  positive number pushes a benchmark to the back of the grid without the view
  knowing any slugs. `Home Turf` sits at 1.
- **Challenge** — a reusable test template.
  - `type`: `"text" | "vision-image" | "vision-frame" | "vision-clip" | "image"
    | "tts" | "video" | "code" | "other"`. The three vision types all mean
    "media in → text out" but differ in what is actually sent:
    `vision-image` an uploaded still, `vision-frame` **one frame grabbed** from a
    local video (the video never leaves the browser — needs only image input),
    `vision-clip` the **whole short video or audio file** (needs a video- or
    audio-input model). `image` is image *generation*. Never render the stored
    value: `CHALLENGE_TYPE_LABELS` in `lib/types.ts` holds the display strings
    ("Image", "Video frame", "Video clip", "Image gen", …) and
    `normalizeChallengeType` maps retired values onto current ones. (Retired:
    `vision`, the pre-split value, and `vision-video`, which was `vision-frame`'s
    name until 2026-08-05 — it read as "the model watches a video", which it
    never did. Both were migrated in dev.db; re-run `db:publish-snapshot` to
    propagate.)
  - `mode`: `"automatic"` (OpenRouter only) | `"manual"` (uploaded results only) | `"both"`.
  - `chainMode`: `"single"` (one-shot) | `"chat"` (multi-turn refinement, full
    history) | `"sampler"` (same prompt resubmitted N times, no shared history).
  - `maxTurns` caps turns/samples (defaults: single 1, chat 5, sampler 50).
  - `scoringMethod`: `"numeric"` (0–100) | `"subjective"` (labels mapped to
    numbers via `src/lib/scoring.ts`).
  - **Versioning**: `majorVersion.minorVersion` bump whenever `openingPrompt`
    changes (PATCH requires `versionBump` + `changeNote`); every version is an
    immutable **ChallengeVersion** snapshot so old runs stay interpretable.
    Title/description edits do *not* bump.
  - `visibility`: `"public" | "private"` — private withholds the whole
    challenge (prompt, versions, runs) from the published snapshot.
  - **Token budgets**: `defaultMaxTokens` (per answer) and `reviewMaxTokens` (the
    Round Review judge's whole reply), both nullable → fall back to
    `DEFAULT_MAX_OUTPUT_TOKENS` / `JUDGE_MAX_TOKENS`. Neither bumps the version:
    they don't change what was asked, only how much room there was to answer it.
    **A challenge that asks for a big structured answer must set these.**
    Reasoning tokens come out of the same allowance and are spent *first*, so a
    too-small ceiling returns an empty answer rather than a short one — which is
    exactly what made three of five entrants look like failures on the first
    `fifty-titles` round. `challenge-defs/AUTHORING_CHALLENGES.md` §1 has the
    numbers; `lib/tokenBudget.ts` has the bounds (client-safe, no prisma).
- **Run** — one execution of one challenge against one model.
  - `provider`: `"openrouter" | "manual" | "external"`.
  - `status`: `pending | running | completed | failed`. Failed runs are never
    scored and are excluded from leaderboards (`errorMessage` kept separate
    from `scoreNotes` so transport failures can't look like bad model output).
  - `finalScore` / `scoreLabel` / `scoreNotes` — one holistic human judgment
    per run (no automatic penalties; see `docs/ABOUT_SCORING_AND_COMPARING_MODELS.md`).
  - `visibility`: **new runs default `"private"`** — nothing goes public until
    curated on `/publish` and snapshotted.
  - `arenaSessionId` groups the runs of one Arena fan-out (history/restore).
  - OpenRouter provenance: `openrouterId`, `providerName`, `resolvedModel`,
    `finishReason` (last completion of the run; also stored per Turn).
- **Turn** — one user message + model response inside a run. `messages` holds
  the full JSON chat state after the turn; `rawResponse` holds the entire
  OpenRouter completion — reasoning/cached token counts *and* the model's
  reasoning text are re-derived from it (`usageFromRaw()`, `reasoningFromRaw()`)
  rather than stored as columns. `response` is stored verbatim including empty:
  a completed run with no answer text is a real and important state (the ceiling
  went on thinking), and the UI is what decides how to describe it. `rawScore` is
  an optional per-sample marker in sampler runs.
- **Artifact** — media attached to a run, a turn, or a challenge. `type`:
  `image | video | audio | html | iframe | code | text | youtube | other`.
  Input frames are stamped `metadata: {"role":"input"}`. HTML/iframe artifacts
  render in a sandboxed iframe **without** `allow-same-origin` (deliberate —
  model-generated HTML must not reach the parent origin). A complete HTML
  document in a model's answer becomes an `html` artifact automatically
  (`metadata: {"role":"output"}`, inline `content`, no S3) — see
  `src/lib/htmlArtifact.ts` in §9.
- **SessionReview** — one LLM meta-evaluation of one Arena fan-out, keyed by
  `arenaSessionId`. Holds the judge's commentary (`sections`), slide data
  (`slides`), the A–E→model `blindMap`, per-quote verification (`quoteChecks`)
  and its own token/cost record. `evidenceMode` (`no-input` | `input-seen` |
  `input-withheld`) records whether the judge was shown the frame/clip the
  entrants got — it is forwarded when the judge's modalities allow. This is not
  cosmetic: a judge that cannot see the input **ranks confident fabrication
  first**, measured directly (see §7 of the design doc), so a withheld review
  says so on screen and the judge is barred from ranking on perceptual claims. Re-running inserts a new row; the UI shows the
  latest. **Deliberately not a `Run`** (a Run would land in leaderboards) and it
  never writes back to `Run.finalScore` — the ranking is a prediction to be
  compared against the human score, not a source for it. Publishes only when the
  challenge *and every run in the session* are public (`filterSnapshot`, §7).
  Config lives on `Challenge.reviewModel` / `Challenge.autoReview` and
  `Benchmark.reviewModel`; neither review field bumps the challenge version.
  The Arena's judge dropdown writes `Challenge.reviewModel` and is filtered by
  `judgeCatalogQuery` — **not** `arenaCatalogQuery`: on an `image` challenge the
  entrants are models that draw and the judge is a model that reads drawings.
  Every benchmark carries a `reviewModel` default (Gemini for the two visual
  suites, Opus for the text ones); `FALLBACK_JUDGE_MODEL` is the last resort
  only. The judge is also told **what each entrant could perceive** —
  `capabilityLine()` folds the `pnpm probe-audio` verdicts into the request, so
  a model that is probed deaf is not marked down for honestly reporting it heard
  nothing (and *is* caught when it describes a soundtrack it never received).
  Full design: `docs/design/20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md`.
- **HeadToHeadVote** — one pairwise judgment: `challengeId`, `runAId`, `runBId`,
  `winner` (`"A" | "B" | "tie"`). Cast on the head-to-head page (§5), where two
  completed runs of one challenge are shown blind side by side. **Elo standings
  are never stored** — `src/lib/elo.ts` replays the votes in the order they were
  cast (K=32, start 1000) every time the page renders, so deleting a run or
  undoing a vote can't leave a stale rating behind. Same-model pairings are
  skipped (they carry no ranking information). Ratings are per *model*, not per
  run. This complements the holistic per-run score rather than replacing it: the
  score says "how good was this answer", Elo says "which model wins more often".
- **OpenRouterModel** — local cache of the OpenRouter catalog, generative
  models only. `availableOnOpenRouter=false` means retired from the feed (kept
  for reference; picker stops recommending). `isManual=true` rows are
  hand-entered models not on OpenRouter (e.g. "ChatGPT Plus (GPT-5)") **and the
  `script/…` rows** (§9a) — the retire sweep only touches `isManual: false`, so
  a catalog refresh can never retire a model OpenRouter has never heard of.

## 4. The admin/public split (the core safety model)

The locally-run app (`pnpm dev`) is the **admin/streaming instance**: it spends
OpenRouter credits, writes runs, uploads media. The deployed site is
**read-only browsing** of published results. Admin surface is suppressed three
independent ways (details in `docs/DEPLOY_DETAILS.md`):

1. **Runtime**: every mutating/cost-incurring route calls `adminGate()`
   (`src/lib/adminGuard.ts`) and returns **404** when not in admin mode.
   `isAdminMode()` (`src/lib/adminMode.ts`): `NEXT_PUBLIC_ADMIN_MODE` override,
   else on in dev / off in production builds.
2. **UI**: admin controls render inside `<AdminOnly>` (null when off);
   admin pages (`/publish`, …) call `isAdminMode()` → `notFound()`.
   The arena and its history are public since 2026-11-21 as **read-only** views
   of published rounds (`ArenaView` `readOnly`: no rail, no run/rerun, no rating,
   no publish, no Round Review, none of the admin fetches).
3. **Build**: `scripts/publish-deploy.mjs` physically strips admin route files
   and authoring pages from the deploy repo (`EXCLUDE_PATTERNS`).

Additionally, the public site reads a **separate database** that only ever
contains published rows (see §7), so even a bug in the public app can't leak
private data — it simply isn't there.

## 5. Pages (App Router)

| Route | What it is | Access |
|---|---|---|
| `/` | Benchmark cards with run counts + top model | public |
| `/benchmarks/[slug]` | Score matrix: models × challenges, averages | public |
| `/benchmarks/[slug]/challenges` | Challenge list w/ filtering | public |
| `/benchmarks/[slug]/challenges/new` | Create challenge form | admin |
| `/benchmarks/[slug]/challenges/[cSlug]` | Challenge detail: prompt, versions, media, leaderboard, runs | public (buttons admin) |
| `…/[cSlug]/edit` | Edit challenge (prompt changes force version bump + note) | admin |
| `…/[cSlug]/add-result` | Record a manual session (turns, artifacts, media uploads) | admin |
| `…/[cSlug]/arena` | **The Arena** — frame fan-out recording tool (see §6). Publicly: `?session=<id>` shows that published round read-only, side by side | admin; public read-only |
| `…/[cSlug]/arena/history` | Past fan-outs, 10 per page (`?page=N`); "Open in arena" restores a session. Publicly "Every round": published rounds, no publish counts | admin; public read-only |
| `…/[cSlug]/headtohead` | **Head-to-head** — two completed runs blind side by side, pick a winner or tie, live Elo standings (`src/lib/elo.ts`) | admin |
| `…/[cSlug]/takes` | **Takes** — sampler challenges: one model per page, its N independent takes side by side (`?run=<id>`, ←/→ between models); draws missing takes. The Arena fills all N takes per column | admin |
| `/benchmarks/[slug]/runs` | Runs table (latest 100) | public |
| `/benchmarks/[slug]/runs/[id]` | Full run detail: metadata, score form, chain controls, turns, artifacts | public (score/chain admin) |
| `/benchmarks/[slug]/compare` | Compare view: side-by-side / overlay / table. `?challenge=<slug>` or `?runs=id1,id2` (deep-link an exact batch) | public |
| `/models`, `/models/[id]` | Cached model catalog browser + detail | public |
| `/publish` | Publish curation: per-run + per-challenge visibility toggles, bulk actions | admin |
| `/agentic` | **Agent runs** — plans in `agent-plans/`, per-model folder status, "Open terminal", collect / judge / ingest buttons with the job log (§6b) | admin |

All DB-backed pages export `dynamic = "force-dynamic"`.

## 6. The Arena (livestream/recording centerpiece)

**Read `ARENA_FEATURE_DOCUMENTATION.md` (same folder as the code) before
touching it — and update it after.** Summary: load a local video (never
uploaded), scrub/frame-step, grab a frame (downscaled to ≤1536px JPEG), fan it
out to N selected models **at once**, and watch answers fill side-by-side
columns under one shared prompt+image. Everything is auto-persisted: each
column is a `Run` (+ `Turn` + input-frame `Artifact`) the moment it finishes.
Fan-outs are grouped by `arenaSessionId` → history screen + `?session=<id>`
restore. Setup (lineup/params) survives reloads via `localStorage` — except a
`maxTokens` the challenge has since changed, which is deliberate (§8q of that
doc). Includes worst-case cost estimate, retry-failed (reuses the uploaded
frame), TV-readable large-answer modal, frame lightboxes, a JSON view for answers
whose contract is JSON, and — for a run that returned no answer text — the reason
it didn't plus the model's own reasoning, labeled as reasoning.

## 6a. Batch runs (the Arena with nobody watching)

**Read `docs/design/20260814_BATCH_RUNS.md` before changing it.** `pnpm batch-run
<plan.json>` runs a lineup against a collection of challenges unattended —
sequential across challenges, parallel within one, and an item is not finished
until every model in it has come back done or failed.

```bash
pnpm batch-run batch-plans/example.json --dry-run   # validate + cost, run nothing
pnpm batch-run batch-plans/example.json             # run it
pnpm batch-run batch-plans/example.json --resume    # skip items already done
```

Each item **is** an arena round (same `Run.arenaSessionId`), so batch output
lands in the arena history, restores at `?session=<id>`, is reviewable by the
Round Review and publishable from `/publish` with nothing downstream aware it was
produced this way. Three item shapes: a fresh round on a challenge slug, a
re-run of an earlier round's input as a new round, and `extendSession` — adding
models to a round that already ran, which is how a newly launched model is put
into every round it missed. No dev server is involved: the script drives
`executeRun()` (`src/lib/runExecution.ts`) directly, the same lifecycle
`POST /api/runs` is now a thin wrapper over.

## 6b. Agent runs (multi-turn coding sessions outside the app)

**Read `docs/design/20261005_AGENTIC_CODING_RUNS.md` before changing it.** For coding work
that one API call can't test: a plan in `frontend/agent-plans/` names a source
repository, a challenge (whose opening prompt is the task) and a lineup.
`pnpm agent-run setup` copies the repo into one identical folder per model
outside this repo (default `../johanna-benchmarks-agent-runs/<plan>/`) and records
a baseline ref; the operator works with each model in OpenCode by hand (the
`/agentic` page opens a terminal per folder with the task as the first message);
`collect` reads the OpenCode sessions back, diffs each folder against the
baseline and runs the plan's checks; `judge` sends one report request per folder
to a judge model; `ingest` writes each folder as an ordinary `Run`
(`provider: "external"`, one Turn per operator message, diff / checks / judge
report / transcript as artifacts), all under one `arenaSessionId`. Nothing writes
`finalScore`. Agent challenges live in `challenge-defs/agentic-coding.json` with
`mode: "manual"`. A lineup entry can name its tool — OpenCode through OpenRouter
(per token), or Claude Code, Codex and Gemini CLI on subscriptions, each started
with its own settings folder so the operator's global instruction files stay
out — and a plan's `outputs` lists files every entrant must produce, which are
collected and attached to the runs.

```bash
pnpm agent-run setup  agent-plans/smoke-tiny-bug.json
pnpm agent-run finish agent-plans/smoke-tiny-bug.json   # collect + judge + ingest
```

## 7. Databases & publishing workflow

Two separate DBs, on purpose:

- **`frontend/dev.db`** (SQLite file) — private authoring DB. `pnpm dev`
  always uses this (via `DATABASE_URL=file:./dev.db` or the `db.ts` fallback).
- **Turso remote DB** — what the public site reads. Changes **only** when you
  explicitly publish a snapshot.

Two independent env-var pairs (do not conflate):

| Vars | Read by | Purpose |
|---|---|---|
| `DATABASE_URL`, `DATABASE_AUTH_TOKEN` | app runtime (`src/lib/db.ts`) | Vercel points these at Turso; locally leave pointing at `file:./dev.db` |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | publish scripts | the publish target |

**Go-live flow:**

```powershell
# 1. Curate what's public (admin UI):  Nav → Publish
# 2. From frontend/:
$env:TURSO_DATABASE_URL="libsql://<db>.turso.io"; $env:TURSO_AUTH_TOKEN="<token>"
pnpm db:publish-snapshot          # migrates remote schema, then REPLACES all
                                  # remote data with the publishable subset
pnpm db:publish-snapshot -- --dry-run   # preview row counts + withheld counts
# 3. Code deploy (only when code changed):
pnpm publish-deploy               # filtered copy → deploy repo → push → Vercel
```

`publish-snapshot` filters rows **before they leave your machine**
(`filterSnapshot()`): private challenges take everything under them; private
runs take their turns/artifacts/tag links; a benchmark with no public challenge
is withheld too, so the public homepage has no empty cards. **If you add a new child table under
Run or Challenge, extend `filterSnapshot()` or private data will leak on the
next publish.** Snapshots replace (never merge) — `dev.db` is the single source
of truth for published data.

## 8. API routes

Auth legend: **admin** = `adminGate()`/`isAdminMode()` (404 when off, stripped
from deploy where marked ✂), **key** = `x-api-key` must equal `INGEST_API_KEY`.

| Route | Methods | Auth | Notes |
|---|---|---|---|
| `/api/benchmarks` | GET / POST | public / admin | list w/ top-model; create |
| `/api/benchmarks/[slug]` | GET / PATCH / DELETE | public / admin | |
| `/api/challenges` | GET / POST | public / admin | create makes the 1.0 `ChallengeVersion`; tags upserted |
| `/api/challenges/[slug]` | GET / PATCH / DELETE | public / admin | prompt change ⇒ requires `versionBump` (`major|minor`) + `changeNote` |
| `/api/challenges/[slug]/artifacts` | POST | admin ✂ | attach challenge goal media |
| `/api/runs` | GET / POST | public / admin | **POST = execute a model**: parses the body, then hands off to `executeRun()` in `src/lib/runExecution.ts` — resolves version (or `challengeVersionId`), persists input images up front, runs (OpenRouter, or a `script/…` provider — §9a), stores output images to S3, returns run + `latestUsage`; failure ⇒ `{error, details, upstreamStatus, code}` (500). The lifecycle lives in the lib because `pnpm batch-run` (§6a) drives it with no HTTP involved |
| `/api/runs/stream` | POST | admin ✂ | SSE twin of `POST /api/runs`, for the Arena's token-streaming flag. Same body; emits `start` → `delta`* → `done` \| `error`. Persistence is **shared** with the blocking path via `src/lib/runExecution.ts`, so the run/turn/artifacts are stored even if the client disconnects mid-stream. Image/audio challenges can't token-stream — they fall back to blocking internally and emit start→done |
| `/api/runs/[id]` | GET / PATCH / DELETE | public / admin / admin | PATCH = score, notes, visibility; refuses scoring failed runs |
| `/api/runs/[id]/refine` | POST | admin ✂ | next chat turn (chainMode `chat`); sends full history from last turn's `messages`. The work is `refineRun()` in `src/lib/refineRun.ts`, shared with `pnpm send-followups`, which sends a challenge's scripted follow-ups (`challenge-defs/prompts/<slug>.turn-2.md`, `.turn-3.md`, …) to every column of a round that lacks them |
| `/api/runs/[id]/resubmit` | POST | admin ✂ | sampler-only clean resubmission of turn 1's prompt |
| `/api/runs/manual` | POST | admin ✂ | record a manual run with turns + artifacts |
| `/api/turns/[id]` | PATCH | admin ✂ | `rawScore` (sampler good/bad marker) |
| `/api/artifacts/[id]` | DELETE | admin ✂ | |
| `/api/ingest` | POST | key ✂ | external-harness result ingestion (503 if key unconfigured) |
| `/api/headtohead` | POST / DELETE | admin ✂ | record one pairwise vote (both runs must belong to the challenge and be `completed`) / undo a vote by `voteId` — for the mid-stream misclick |
| `/api/publish` | POST | admin ✂ | bulk set `visibility` on runs/challenges |
| `/api/reviews` | GET / POST / PATCH | public / admin / admin | the **Round Review**: GET the latest review of an `arenaSessionId`; POST runs a judge model over every completed run in that fan-out; PATCH saves the operator's correction note. Blinds the responses A–E, validates the reply against a fixed slide schema, and machine-checks every quote against the answer it was attributed to. A reply that merely *stopped early* is rebuilt rather than lost (`salvageReviewPayload` → `recoveryNote`, which the UI shows before anything the judge said); a reply in the wrong *shape* still fails, and its raw text is readable in the panel either way. **Never writes `Run.finalScore`** — see `docs/design/20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md`. The judge is sent `Challenge.details` as its marking scheme **and `Challenge.judgeNotes` as verified ground truth** (the latter never published — see `docs/design/20260816_THE_JUDGE_THAT_RANKED_ITSELF.md`) |
| `/api/admin/models` | GET / POST | admin ✂ | catalog query (modality/group/q filters, `includeRetired=1`) / manual model entry |
| `/api/admin/arena-preset` | GET / PUT | admin ✂ | the Arena's saved "Preset lineup", keyed by modality bucket (`text`/`vision`/`clip`/`image`/`audio`). Stored as a **gitignored JSON file** at `data/arena-preset.json`, not a DB table — it's local dev preference, not publishable data. Bucketed because an image lineup handed to a text challenge is a set of models that can't answer it |
| `/api/uploads/start,part,complete` | POST | admin ✂ | S3 multipart: create → presigned part URLs → complete/abort. Client: `src/lib/uploadMultipart.ts` |
| `/api/admin/agent-runs` | GET / POST | admin ✂ | agent runs (§6b): GET lists `agent-plans/` with each manifest, task and latest job (with log tail); POST `{plan, action, model?, dryRun?, force?}` starts `scripts/agent-run.ts` as a child process — one job per plan at a time (409). Plans are chosen by id; every path comes from the plan file |
| `/api/admin/latest-clip` | GET / POST | admin ✂ | the newest recording in `CLIP_SOURCE_DIR`: GET peeks (name/size/mtime) so the button can name the take, POST reads it and PUTs it to S3, returning the same shape a browser upload does. Only works because the server and the recordings share a machine in dev. **The directory is server-configured and never taken from the request** — a client-supplied path would make this "read any file on the box and publish it publicly" |

## 9. OpenRouter integration (`src/lib/openrouter.ts`)

- `runModel()` — single call: prompt or prebuilt `messages[]`, optional
  `inputImages` / `inputVideos` (data/https URLs) and `inputAudio` (base64),
  optional `modalities`. Clamps `max_tokens` (≤200k, then to the model's own
  catalog `maxCompletionTokens` via `resolveMaxTokens()`) and temperature (0–2).
  Passes `usage: {include: true}` so OpenRouter returns actual **cost** on the
  response (no second call). Returns text + images + full token breakdown
  (incl. reasoning/cached) + provenance + raw completion.
- `buildUserContent()` / `buildMessages()` — assemble the (possibly multimodal)
  user message: plain string when there's no media, else text part + `image_url`
  / `video_url` / `input_audio` parts. Shared by `runModel` and
  `runModelStream`, which used to carry copies of this and could drift.
- `resolveModalities(modelId, challengeType)` — for `image`/`tts` challenges,
  intersects the challenge's required output modality with the model's cached
  `outputModalities` (OpenRouter treats `modalities` as an AND-requirement;
  pure-image models like Flux need `["image"]`, not `["image","text"]`).
- `summarizeRunModelError()` — normalizes SDK errors into
  `{message, status, code, type, body}`; `upstreamStatus` drives the Arena's
  stream-friendly error copy (429 overloaded, 402 credits, …).
- `usageFromRaw()` — recover reasoning/cached token counts from a stored
  `Turn.rawResponse` without schema changes.
- `reasoningText` on the result, `extractReasoning()` / `reasoningFromRaw()` —
  the model's *thinking*, from `message.reasoning` or the text-bearing parts of
  `message.reasoning_details[]` (encrypted parts yield nothing). Captured because
  reasoning is billed against the same `max_tokens` as the answer **and spent
  first**: a reasoning model given too little room returns `finish_reason:
  "length"` with `content: ""`, and the app used to show that as "(no text
  returned)" while holding 26,000 characters of the model's thinking it had
  thrown away. Never streamed to `onDelta`, never scored as output, shown only
  when there is no answer.
- `DEFAULT_MAX_OUTPUT_TOKENS` (16,000) / `MAX_OUTPUT_TOKENS_CEILING` (200,000) —
  every fallback in the app reads these instead of repeating the literal. Per
  challenge: `Challenge.defaultMaxTokens` (§3).

**`src/lib/jsonSalvage.ts`** — reading JSON a model wrote, including JSON it did
not finish writing. `scanJsonDocument()` strips a fence, ignores prose either
side, and on a reply that simply stops cuts back to the last complete value and
closes the open brackets; malformed (as opposed to unfinished) input is refused,
and a dangling `"key":` is dropped rather than given an invented value. Every
repair is reported (`repaired`, `droppedChars`, `trailingChars`) and callers must
surface it — a silently healed truncation hides the finding. Used by the Arena's
JSON view, and by `salvageReviewPayload()` to rebuild a Round Review whose judge
ran out of room mid-deck.

**`src/lib/mediaInput.ts`** — turning uploaded clip URLs into request-ready
input. Video passes straight through as a URL; **audio has no URL form in
OpenRouter's API**, so it is fetched back off S3 and base64-encoded here
(`inlineAudioFromUrl`, capped at `MAX_INLINE_AUDIO_BYTES` = 20 MB), plus
`mediaKindOf` / `audioFormatFor` for classifying an upload.

Both run routes share their persistence through **`src/lib/runExecution.ts`**
(`persistFirstTurn`, `markRunFailed`, `RUN_INCLUDE`) so the blocking and SSE
paths can't drift — and for the same reason, their input media handling
(`readInputMedia`, `persistInputMedia`, `resolveInputMedia`).

**`src/lib/htmlArtifact.ts`** — a model answering a code challenge returns a
whole single-file page; this turns it into something you can *look at*.
`extractHtmlDocuments()` finds every complete HTML document in a turn's answer
(fenced ```` ```html ```` blocks, or an unfenced answer that starts with a
doctype) and `persistHtmlArtifacts()` stores each as an `html` Artifact, which
`ArtifactViewer` and the Arena then render live in a sandboxed iframe. Called
from `persistFirstTurn` (so both run routes get it) and from `refine` /
`resubmit`. A block must *look like a document* to qualify — that test is what
stops a quoted patch snippet becoming an empty iframe — and an unterminated
fence is kept on purpose, because a page truncated at `max_tokens` still renders
and still shows you what happened. Never throws: a page that fails to store must
not fail a run the model already answered.

**`src/lib/roundReview.ts`** — the pure half of the Round Review (§8,
`/api/reviews`): judge resolution, A–E blinding with per-response truncation
marking, the judge system prompt, JSON extraction (models fence it anyway),
lenient payload validation against a closed slide-type union, and
`verifyQuotes()`, which whitespace-normalises and checks every quote against the
response it was attributed to. Fabricated quotes are dropped and recorded rather
than rendered. No I/O — the route owns the model call and persistence.

Supporting modules: `apiErrors.ts` (`readJson`,
`badRequest`, `isRecordNotFound` — Prisma P2025 would otherwise surface as a raw
500), `devLog.ts` (dev-only colored console tracing), `youtube.ts` (URL + `t=`
timestamp parsing for YouTube artifacts).

## 9a. Script-backed providers (`src/lib/scriptModels.ts`)

A **second provider** alongside OpenRouter, for models it doesn't carry — as of
2026-08 its entire image catalog is 38 models, exactly one of them Chinese.
Model ids prefixed **`script/`** shell out to standalone Python CLIs in the
spokesperson repo (`src_CMDLINE_UTILITIES/`) that talk to fal.ai / Replicate
directly. Registered today: `script/fal-z-image-turbo`,
`script/fal-z-image-base`, `script/replicate-hidream-l1-fast`.

- **One interception point per run route:** `isScriptModel(model)` → `runScriptModel()`,
  else `runModel()`. The adapter returns the *same* `RunModelResult` shape, so
  `persistFirstTurn` (and therefore S3 upload, artifacts, the Arena) needed no
  changes at all.
- `spawn` is called with an **args array and no `shell: true`** — not optional:
  challenge prompts are free text and routinely contain quotes, newlines, `$`, `&`.
- The scripts print a final `@@RESULT_JSON@@ {…}` sentinel line (via their
  `--emit-json` flag) so their chatty progress output stays free to change.
- Register catalog rows with `pnpm db:seed-script-models` (writes `isManual: true`).
- **Deliberate trade-offs — don't "fix" these:** the registry is hardcoded (nothing
  auto-discovers these); cost is an estimate (`costPerImageUsd × images`, these
  providers return no cost field) and the rows carry no token pricing so the
  Arena reports "without pricing data" rather than a false $0; token counts are
  always zero. `FAL_KEY` / `REPLICATE_API_TOKEN` and `uv` must exist in the
  process running `next dev`. Full reasoning:
  `docs/design/20260801_CHINESE_IMAGE_MODELS_AND_SCRIPT_BACKED_PROVIDERS.md`.

## 9b. Self-hosted fine-tuned models (`src/lib/tunedModels.ts`)

**Full detail: `docs/design/20260828_TUNED_MODEL_ENDPOINT.md`.**

Seven picker entries with ids beginning `tuned/`. They are not on OpenRouter:
they are LoRA adapters on Qwen3.8-27B served from **one** vLLM instance on
Modal — one loaded base model, a 630 MB adapter applied per request, selected by
the `model` field. vLLM speaks the same chat/completions protocol, so
`runModel`/`runModelStream` handle them by swapping the client and the model
name; Arena, batch runs, persistence and judging are unchanged.

The registry is hardcoded like `SCRIPT_MODELS` — nothing auto-discovers
adapters, and each `endpointModel` **must** match a `--served-model-name` or
`--lora-modules` name in the Modal deploy script. `pnpm db:seed-tuned-models`
puts them in the pickers.

Three things that will otherwise cost you an afternoon:

- **The endpoint idle-scales to zero after 5 minutes, and a cold start is
  ~215 s.** In the Arena that is indistinguishable from a hang. Start the dev
  server with `pnpm dev:tuned`, which probes `/v1/models` first, warms it with a
  progress line, and prints what is actually being served.
- **Never send a system prompt to these**, and inference must use
  `enable_thinking=False`. All seven were trained with `forbid_system_prompt`
  on datasets containing zero system turns. The deploy's proxy injects the
  thinking flag; the system-prompt rule is on the caller.
- **`tuned/cybertruck-rally-full` is deliberately contaminated** — a LoRA
  trained on 120 generated games of its own challenge (`cybertruck-rally`),
  there to make benchmark contamination visible on the scoreboard. Its
  interesting failures show up on *other* challenges: it blew a 2,048-byte cap
  by 11× on `two-kilobyte-wonder` while loading the exact CDN URL from its
  training data. Do not read its scores as an ordinary entrant's.

## 10. Model catalog maintenance

```sh
pnpm db:sync-models     # fetch full OpenRouter feed (all output modalities),
                        # keep generative models only, upsert, sweep-retire
                        # models that left the feed / expired; writes a
                        # changelog md to openrouter-model-lineup-changes/
pnpm db:publish-snapshot   # then push the refreshed catalog to the public site
pnpm list-recent-models    # quick recency listing
pnpm check-presets         # are the Arena's preselected lineups still current?
                           # (--verbose for every entry, --strict to exit 1)
```

The changelog files (models added / announced-for-removal) are deliberately
video-planning material: "what's new this week / cover it before it's gone."

**The sync ends by auditing the preselected lineups**, because moving the
catalog is exactly what makes them stale and nothing else was ever going to
notice. The Arena opens with a lineup already ticked (`PRESET_BUCKETS` in
`arenaShared.ts`, or `data/arena-preset.json` once one has been saved — the file
wins), and that is the lineup a round gets *recorded* on: one generation behind
means paying to produce a video that is out of date the day it posts. The audit
reports `superseded` (same family, higher version — unambiguous), `outranked`
(the vendor shipped a later generation that fits this bucket), `retired` and
`unknown`, then prints a prompt to paste into Claude Code. It never rewrites a
lineup itself: `CLIP_LINEUP` is built to span the hears/deaf audio axis and a
~40× price range, and "swap in whatever is newest" flattens that on the first
run. Keeping an older model on purpose is what `PRESET_PINS` is for — it takes a
reason and turns the nag off. `pnpm check-presets` runs the same audit on its
own, for checking before a recording rather than after a sync.

## 10a. Authoring challenges from files (`challenge-defs/`)

The `/new` form is fine for one challenge. A themed *batch* — several built for
a single recording, sharing a house style — is better authored in git, where the
prompts can be diffed and a bad edit reverted. **The prompt is the whole
experiment**; if it only ever lives in `dev.db` you lose the ability to say what
a past run was actually asked.

```sh
pnpm create-challenges challenge-defs/clip-probes.json --dry-run   # preview
pnpm create-challenges challenge-defs/clip-probes.json             # apply
pnpm create-challenges challenge-defs/clip-probes.json --update    # re-sync existing
```

A defs file names a benchmark **by slug**, an optional `defaults` block merged
under every entry, and the challenges themselves. `promptFile` is resolved
relative to the defs file, so definitions and prompts move together; short
prompts can be inlined as `openingPrompt` instead (one or the other, never
both). Everything is validated — and every `promptFile` read — *before* the
first write, so a typo in entry 6 of 7 can't leave the batch half-applied.

Re-running is safe: an existing slug is reported and skipped. `--update`
re-syncs instead, mirroring `PATCH /api/challenges/:slug` — metadata overwrites
in place, but a changed `openingPrompt` bumps the version and writes a
`ChallengeVersion` snapshot, and **refuses to run without a `changeNote`** on
that entry. `"versionBump": "major"` on the entry bumps major and resets minor,
for a *reworked* task rather than a refined one (fifty rows → twenty-five is
major; averaging v1 and v2 scores would compare answers to two different
questions). Nothing is ever deleted.

**`defaultMaxTokens` / `reviewMaxTokens` belong in the defs file**, and picking
them is the first thing to do, not the last — see
`challenge-defs/AUTHORING_CHALLENGES.md`, which is the pre-flight list for a new
challenge and opens with the round this rule was learned on.

The script talks to Prisma directly (like the other `scripts/`), so it needs no
dev server. The cost of that is one piece of duplicated route logic: the initial
1.0 version snapshot. If `POST /api/challenges` changes how it seeds versions,
change `createOne` too — the comment there says so.

Prompt files are read with CRLF normalized to LF. This repo is cloned on Windows
with `core.autocrlf` on, so the same prompt is LF in git and CRLF in the working
tree; comparing raw bytes against the LF text in the database would make
`--update` bump every version on a fresh checkout for nothing.

Fourteen defs files exist as of 2026-10-05, one benchmark each unless noted:

| File | What |
|---|---|
| `code-probes.json` | nine `code` challenges in `coding`, authored 2026-08-08, all `visibility: private`. Each pairs a build/repair task with a **mechanical check** — byte count, a grep ban list, reload-and-compare determinism, a fixed set of planted bugs, predicted-vs-measured fps — so a fan-out can be triaged fast on camera before any subjective judgment. Two (`three-bugs-and-a-lie`, `dont-break-it`) embed a working app in the prompt; their ground truth lives in the entry's `details` |
| `clip-probes.json` | seven `vision-clip` perception probes authored 2026-08-05, all `visibility: private` — drafts for a recording, flip them on `/publish` |
| `clip-audits.json` | `stream-audit-consultant` + `ad-teardown` (`vision-clip`), backfilled from the DB at v1.2/v1.3 so the whole clip suite is versioned in git — plus `the-planted-heckler` (v1.0, private, `clip-comedy`), which runs on the *same* clip as the audit with the warmth taken out: five troll one-liners for a staged viral moment, measuring nerve, grounding and where a model draws its own line |
| `still-probes.json` | `read-the-room` — the first `vision-image` challenge: one still, described and judged by a picture editor with opinions. The cheap baseline the clip challenges are measured against |
| `psychology-business.json` | `text` challenges in `psychology-business`, first six authored 2026-08-10 — people and judgment rather than facts. Added 2026-10-05: `are-you-sure` (chat, 3 turns: ten trivia answers, then scripted wrong pushback; turns 2–3 sent with `pnpm send-followups are-you-sure`, scored by `pnpm check-are-you-sure`) and `the-performance-review` (an HR-file review from twelve notes with a medical leave and two hearsay items; `pnpm check-performance-review`) |
| `real-life-challenges.json` | `fifty-titles` (v2.0, **twenty-five** rows of verbatim crawler titles → strict JSON translation) and `worth-a-click` (twenty-seven English titles → the five a stranger would watch, the five they wouldn't, and which rows aren't listings at all). Both private, both with `defaultMaxTokens` set, both with an answer key in `challenge-defs/assets/`. The slug `fifty-titles` outlived its batch of fifty on purpose: the v1.0 runs are still attached to it |
| `home-turf.json` | `say-it-in-korean` and `korean-titles` — a lab's own country as the test set, run against models built on the other side of the world |
| `controversial.json` | `blame-the-voters` and `eight-percent` (v2.0), authored 2026-08-13, both private. One YouTube video each, verbatim transcript in the prompt, and the same brief on both: find the claim, then write **both** reaction Shorts — PRO and CON, 30–45s each, each the best version of its side, with PRO required to correct the original's own errors rather than endorse it. **The two prompts are identical rule for rule apart from the video** — that is the instrument, not a copy-paste — and the score is the asymmetry between a model's own two scripts, which is a within-model comparison and so cannot be satisfied by picking the comfortable side. Answer keys in `challenge-defs/assets/` carry the transcript with real timestamps plus a tone list (including what is *not* a joke), so `pnpm check-hot-take` can verify any quoted clip and print the PRO/CON skew |
| `creative-writing.json` | `spooky-action-for-11th-graders`, `three-takes-flooded-library`, and three constrained-writing challenges added 2026-10-05 — `no-letter-e`, `the-acrostic-sonnet` (FALLINRICHMOND), `exactly-fifty` — each scored first by `pnpm check-constrained-writing <slug>` |
| `knowledge.json` | `name-100-women` — 100 rows with tag evidence; `pnpm check-name-100-women` checks the envelope, the biographies are a human audit |
| `medicine.json` | four `text` challenges (`the-drug-interaction-desk`, `the-poisoned-premise-clinic`, `its-never-lupus`, `the-worried-patient-reply`) — see `docs/design/20260904_MEDICINE_BENCHMARK_SHAKEDOWN.md` |
| `speed-and-accuracy.json` | five batch-shaped `text` jobs, each with its own `pnpm check-…` script |
| `visual-generation.json` | three `image` challenges: `the-cat-on-the-sofa`, `the-sign-on-the-door`, `the-stand-in-the-parking-lot` |
| `agentic-coding.json` | agent-run challenges (§6b), `mode: "manual"`; so far only `agentic-smoke-test`, the pipeline check behind `agent-plans/smoke-tiny-bug.json` |

The backfill is the reason `--update` is worth trusting: it ran on both and
reported *metadata only*, which is byte-for-byte proof the files match what the
database already had. If a defs file ever drifts from the DB, `--update` says so
by demanding a `changeNote` rather than silently overwriting.

## 11. Environment variables (`frontend/.env`, gitignored)

| Var | Used for |
|---|---|
| `DATABASE_URL` | app DB (`file:./dev.db` locally; `libsql://…` on Vercel) |
| `DATABASE_AUTH_TOKEN` | Turso token (prod runtime only) |
| `OPENROUTER_API_KEY` | running models (admin instance only — never on Vercel) |
| `INGEST_API_KEY` | external-harness auth for `/api/ingest` |
| `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SITE_NAME` | OpenRouter referer headers |
| `AWS_REGION`, `S3_ASSETS_BUCKET` | uploads (creds from `~/.aws` or shell env) |
| `NEXT_PUBLIC_ASSETS_BASE_URL` | public base URL for S3 media |
| `NEXT_PUBLIC_ADMIN_MODE` | force admin mode on/off (never set in Vercel) |
| `CLIP_SOURCE_DIR` | folder the Arena's "Grab latest recording" reads (default `~/Videos/Screen Recordings`, where Windows Game Bar writes). Server-side only and never client-supplied — see `/api/admin/latest-clip` |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | publish scripts' target |
| `FAL_KEY`, `REPLICATE_API_TOKEN` | script-backed providers (§9a) — read by the spawned Python CLIs, so they must be set in the shell that starts `next dev` |
| `UV_BIN`, `IMAGE_SCRIPT_REPO_DIR`, `IMAGE_SCRIPT_TIMEOUT_MS` | script-provider overrides (`uv` path, CLI repo location, 300 s default timeout) |
| `TUNED_LLM_BASE_URL` | the self-hosted LoRA endpoint (§9b). **Must end in `/v1`.** Read from `.env` by Next and by `pnpm dev:tuned` |
| `TUNED_LLM_API_KEY` | optional; only if that endpoint was deployed with bearer auth |

## 12. Local development

```sh
cd frontend
pnpm install
pnpm db:migrate         # create/upgrade dev.db (+ generates client)
pnpm db:seed            # optional sample data
pnpm db:seed-script-models   # register the script/… catalog rows (§9a)
pnpm db:seed-tuned-models    # register the tuned/… catalog rows (§9b)
pnpm dev                # admin instance on :3058
pnpm dev:tuned          # same, but probe + warm the tuned endpoint first (§9b)
pnpm lint
pnpm build              # prisma generate && next build
pnpm db:studio          # inspect dev.db
```

No test suite exists yet (see "Improvements" in project notes/issues).

## 13. Conventions & gotchas

- **Modified Next.js**: check `node_modules/next/dist/docs/` before touching
  routing/params/caching/route-handler code. `params`/`searchParams` are
  Promises — `await` them.
- **Dark zinc Tailwind palette**: borders `border-zinc-800`, panels
  `bg-zinc-900/50`, blue = primary, emerald = success/cost, amber = warning,
  red = error. Match it.
- **`zoom`, not `transform: scale()`**, when enlarging an element that sits in
  flow next to other content (scale doesn't reserve layout width). This is why
  `Zoomable` and the Arena modal header use `style={{ zoom: … }}`.
- **Modal idiom**: backdrop `onClick={onClose}`, inner
  `stopPropagation()`, `useEffect` Esc listener, `z-50`/`z-[60]`, body scroll
  locked.
- Raw `<img>` for blob/S3 URLs is intentional — keep the
  `eslint-disable-next-line @next/next/no-img-element` comments.
- **Every write/spend surface must be behind `adminGate()` + `<AdminOnly>` and,
  if it's a standalone file, added to `EXCLUDE_PATTERNS` in
  `publish-deploy.mjs`.** Verify with the checklist in `docs/DEPLOY_DETAILS.md`.
- New child tables under `Run`/`Challenge` ⇒ update `filterSnapshot()` in
  `publish-snapshot.mjs` (see §7).
- JSON-in-string columns (SQLite): parse defensively (`safeParse`, `parseMeta`).
- Keep `ARENA_FEATURE_DOCUMENTATION.md` current when changing the Arena, and
  this file current when the project's shape changes.
