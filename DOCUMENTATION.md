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
│   ├── openrouter-model-lineup-changes/   generated model-changelog markdowns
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
| `DEPLOY_DETAILS.md` | deploying, publishing snapshots, env vars, safety model |
| `ABOUT_SCORING_AND_COMPARING_MODELS.md` | touching scoring, leaderboards, comparisons |
| `frontend/src/app/.../arena/ARENA_FEATURE_DOCUMENTATION.md` | modifying the Arena (keep it updated!) |
| `20260619_*.md` (car identification) | vision/car-ID challenge context |
| `20260528_NEW_ANALYSIS_CLAUDE.md`, `20260529_LEFTTODO.md` | history/backlog context |
| `HANDOFF.md`, `RETRIEVE_ALL_OPENROUTER_MODELS.md`, etc. | historical; partially outdated |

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
                └─* Artifact (challenge "goal media")        Tag *─* Challenge/Run
OpenRouterModel  (standalone cached catalog; Run.model is a free string, NOT a FK)
```

- **Benchmark** — a themed bundle of challenges (e.g. "Vision Perception").
  Has `slug`, `color` for UI badges.
- **Challenge** — a reusable test template.
  - `type`: `"text" | "vision" | "image" | "tts" | "video" | "code" | "other"`
    (`vision` = image input → text output; `image` = image *generation*).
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
- **Run** — one execution of one challenge against one model.
  - `provider`: `"openrouter" | "manual" | "external"`.
  - `status`: `pending | running | completed | failed`. Failed runs are never
    scored and are excluded from leaderboards (`errorMessage` kept separate
    from `scoreNotes` so transport failures can't look like bad model output).
  - `finalScore` / `scoreLabel` / `scoreNotes` — one holistic human judgment
    per run (no automatic penalties; see `ABOUT_SCORING_AND_COMPARING_MODELS.md`).
  - `visibility`: **new runs default `"private"`** — nothing goes public until
    curated on `/publish` and snapshotted.
  - `arenaSessionId` groups the runs of one Arena fan-out (history/restore).
  - OpenRouter provenance: `openrouterId`, `providerName`, `resolvedModel`,
    `finishReason` (last completion of the run; also stored per Turn).
- **Turn** — one user message + model response inside a run. `messages` holds
  the full JSON chat state after the turn; `rawResponse` holds the entire
  OpenRouter completion (reasoning/cached token counts are re-derived from it
  via `usageFromRaw()` rather than stored as columns). `rawScore` is an
  optional per-sample marker in sampler runs.
- **Artifact** — media attached to a run, a turn, or a challenge. `type`:
  `image | video | audio | html | iframe | code | text | youtube | other`.
  Input frames are stamped `metadata: {"role":"input"}`. HTML/iframe artifacts
  render in a sandboxed iframe **without** `allow-same-origin` (deliberate —
  model-generated HTML must not reach the parent origin).
- **OpenRouterModel** — local cache of the OpenRouter catalog, generative
  models only. `availableOnOpenRouter=false` means retired from the feed (kept
  for reference; picker stops recommending). `isManual=true` rows are
  hand-entered models not on OpenRouter (e.g. "ChatGPT Plus (GPT-5)").

## 4. The admin/public split (the core safety model)

The locally-run app (`pnpm dev`) is the **admin/streaming instance**: it spends
OpenRouter credits, writes runs, uploads media. The deployed site is
**read-only browsing** of published results. Admin surface is suppressed three
independent ways (details in `DEPLOY_DETAILS.md`):

1. **Runtime**: every mutating/cost-incurring route calls `adminGate()`
   (`src/lib/adminGuard.ts`) and returns **404** when not in admin mode.
   `isAdminMode()` (`src/lib/adminMode.ts`): `NEXT_PUBLIC_ADMIN_MODE` override,
   else on in dev / off in production builds.
2. **UI**: admin controls render inside `<AdminOnly>` (null when off);
   admin pages (`/publish`, arena) call `isAdminMode()` → `notFound()`.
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
| `…/[cSlug]/arena` | **The Arena** — frame fan-out recording tool (see §6) | admin |
| `…/[cSlug]/arena/history` | Past fan-outs; "Open in arena" restores a session | admin |
| `/benchmarks/[slug]/runs` | Runs table (latest 100) | public |
| `/benchmarks/[slug]/runs/[id]` | Full run detail: metadata, score form, chain controls, turns, artifacts | public (score/chain admin) |
| `/benchmarks/[slug]/compare` | Compare view: side-by-side / overlay / table. `?challenge=<slug>` or `?runs=id1,id2` (deep-link an exact batch) | public |
| `/models`, `/models/[id]` | Cached model catalog browser + detail | public |
| `/publish` | Publish curation: per-run + per-challenge visibility toggles, bulk actions | admin |

All DB-backed pages export `dynamic = "force-dynamic"`.

## 6. The Arena (livestream/recording centerpiece)

**Read `ARENA_FEATURE_DOCUMENTATION.md` (same folder as the code) before
touching it — and update it after.** Summary: load a local video (never
uploaded), scrub/frame-step, grab a frame (downscaled to ≤1536px JPEG), fan it
out to N selected models **at once**, and watch answers fill side-by-side
columns under one shared prompt+image. Everything is auto-persisted: each
column is a `Run` (+ `Turn` + input-frame `Artifact`) the moment it finishes.
Fan-outs are grouped by `arenaSessionId` → history screen + `?session=<id>`
restore. Setup (lineup/params) survives reloads via `localStorage`. Includes
worst-case cost estimate, retry-failed (reuses the uploaded frame), TV-readable
large-answer modal, and frame lightboxes.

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
runs take their turns/artifacts/tag links. **If you add a new child table under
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
| `/api/runs` | GET / POST | public / admin | **POST = execute via OpenRouter**: resolves version (or `challengeVersionId`), persists input images up front, runs, stores output images to S3, returns run + `latestUsage`; failure ⇒ `{error, details, upstreamStatus, code}` (500) |
| `/api/runs/[id]` | GET / PATCH / DELETE | public / admin / admin | PATCH = score, notes, visibility; refuses scoring failed runs |
| `/api/runs/[id]/refine` | POST | admin ✂ | next chat turn (chainMode `chat`); sends full history from last turn's `messages` |
| `/api/runs/[id]/resubmit` | POST | admin ✂ | sampler-only clean resubmission of turn 1's prompt |
| `/api/runs/manual` | POST | admin ✂ | record a manual run with turns + artifacts |
| `/api/turns/[id]` | PATCH | admin ✂ | `rawScore` (sampler good/bad marker) |
| `/api/artifacts/[id]` | DELETE | admin ✂ | |
| `/api/ingest` | POST | key ✂ | external-harness result ingestion (503 if key unconfigured) |
| `/api/publish` | POST | admin ✂ | bulk set `visibility` on runs/challenges |
| `/api/admin/models` | GET / POST | admin ✂ | catalog query (modality/group/q filters, `includeRetired=1`) / manual model entry |
| `/api/uploads/start,part,complete` | POST | admin ✂ | S3 multipart: create → presigned part URLs → complete/abort. Client: `src/lib/uploadMultipart.ts` |

## 9. OpenRouter integration (`src/lib/openrouter.ts`)

- `runModel()` — single call: prompt or prebuilt `messages[]`, optional
  `inputImages` (data/https URLs), optional `modalities`. Clamps
  `max_tokens` (≤64k) and temperature (0–2). Passes `usage: {include: true}`
  so OpenRouter returns actual **cost** on the response (no second call).
  Returns text + images + full token breakdown (incl. reasoning/cached) +
  provenance + raw completion.
- `resolveModalities(modelId, challengeType)` — for `image`/`tts` challenges,
  intersects the challenge's required output modality with the model's cached
  `outputModalities` (OpenRouter treats `modalities` as an AND-requirement;
  pure-image models like Flux need `["image"]`, not `["image","text"]`).
- `summarizeRunModelError()` — normalizes SDK errors into
  `{message, status, code, type, body}`; `upstreamStatus` drives the Arena's
  stream-friendly error copy (429 overloaded, 402 credits, …).
- `usageFromRaw()` — recover reasoning/cached token counts from a stored
  `Turn.rawResponse` without schema changes.

## 10. Model catalog maintenance

```sh
pnpm db:sync-models     # fetch full OpenRouter feed (all output modalities),
                        # keep generative models only, upsert, sweep-retire
                        # models that left the feed / expired; writes a
                        # changelog md to openrouter-model-lineup-changes/
pnpm db:publish-snapshot   # then push the refreshed catalog to the public site
pnpm list-recent-models    # quick recency listing
```

The changelog files (models added / announced-for-removal) are deliberately
video-planning material: "what's new this week / cover it before it's gone."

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
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | publish scripts' target |

## 12. Local development

```sh
cd frontend
pnpm install
pnpm db:migrate         # create/upgrade dev.db (+ generates client)
pnpm db:seed            # optional sample data
pnpm dev                # admin instance on :3000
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
  `publish-deploy.mjs`.** Verify with the checklist in `DEPLOY_DETAILS.md`.
- New child tables under `Run`/`Challenge` ⇒ update `filterSnapshot()` in
  `publish-snapshot.mjs` (see §7).
- JSON-in-string columns (SQLite): parse defensively (`safeParse`, `parseMeta`).
- Keep `ARENA_FEATURE_DOCUMENTATION.md` current when changing the Arena, and
  this file current when the project's shape changes.
