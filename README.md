# Johanna Benchmarks

A self-hosted LLM benchmarking platform, built to make **YouTube videos and
livestreams that compare AI models**. You author challenges, run them against
many models at once via OpenRouter (or record manual sessions with
ChatGPT/Claude/etc.), score the results by hand, and publish a curated,
read-only snapshot to a public site.

It is not an automated eval harness. Each run's score is a human judgment.
Measurement scripts (the `check-*` entries in `frontend/package.json`),
screenshot grading of coding pages and an LLM-written Round Review feed that
judgment; none of them writes a score until a person approves it. The videos
show the models answering the same prompt side by side.

- Videos: [youtube.com/@johannahendrix](https://www.youtube.com/@johannahendrix)
- Published results: [benchmarks.johannahendrix.com](https://benchmarks.johannahendrix.com)

> **📖 The real documentation is [`DOCUMENTATION.md`](DOCUMENTATION.md).**
> This file is just the orientation. Read that one before changing anything.

---

## The shape of it in 30 seconds

```
johanna-benchmarks/
├── frontend/     ← the Next.js app. Everything runs from in here.
├── aws/          ← SAM templates (S3 assets bucket)
└── docs/         ← guides, dated design docs, session logs (never deployed)
```

Two databases, on purpose:

- **`frontend/dev.db`** — a local SQLite file. Your private authoring DB. This is
  what `pnpm dev` reads and writes; it holds every run, including the ones you'd
  never publish.
- **A remote Turso DB** — what the public site reads. It changes **only** when you
  explicitly run `pnpm db:publish-snapshot`.

The app you run locally is the **admin instance**: it spends OpenRouter credits,
executes models, uploads media. The deployed site is read-only browsing of
published results, with the admin surface suppressed three independent ways
(runtime gate, UI gate, and physically stripped from the deploy build). See
`docs/DEPLOY_DETAILS.md`.

## Getting it running

```sh
cd frontend
pnpm install
pnpm db:migrate         # create/upgrade dev.db and generate the Prisma client
pnpm db:seed            # optional sample data
pnpm dev                # admin instance on http://localhost:3058
```

You'll need `OPENROUTER_API_KEY` in `frontend/.env` before anything can actually
run a model. The full env-var table is §11 of `DOCUMENTATION.md`.

## The main surfaces

| | |
|---|---|
| **The Arena** | The centerpiece. Load a local video, scrub to a frame, fan that frame out to N models at once and watch the answers fill side-by-side columns. Everything auto-persists as runs. `frontend/src/app/benchmarks/[slug]/challenges/[cSlug]/arena/` |
| **Head-to-head** | Blind pairwise judging of two completed runs, with live Elo standings. |
| **Compare** | Side-by-side / overlay / table views of any set of runs. |
| **Publish** | Curate which runs and challenges are public, then snapshot to Turso. |
| **Models** | Browser over the cached OpenRouter catalog. |

## Going live

```powershell
# 1. Curate what's public:  Nav → Publish
# 2. From frontend/ :
$env:TURSO_DATABASE_URL="libsql://<db>.turso.io"; $env:TURSO_AUTH_TOKEN="<token>"
pnpm db:publish-snapshot        # add  -- --dry-run  to preview row counts first
# 3. Only when code changed:
pnpm publish-deploy             # filtered copy → deploy repo → push → Vercel
```

## Before you write code here

1. **`AGENTS.md` first.** This repo runs a *modified* build of Next.js — its APIs
   and conventions differ from the stock framework. Check
   `frontend/node_modules/next/dist/docs/` rather than going from memory.
2. **`DOCUMENTATION.md` §13** lists the conventions and the traps (the admin-gate
   checklist, `filterSnapshot()`, the `zoom`-not-`scale` rule, JSON-in-string
   columns).
3. **Touching the Arena?** Read `ARENA_FEATURE_DOCUMENTATION.md` in the arena
   folder — and update it after.

## How it was built

Work happens in a private repository, in daily commits since April 2026. The
public repository is generated from it with the same commits and dates; the
build removes credentials, local databases, two unpublished benchmarks and
local machine paths from every commit.

Most of the code was written with Claude Code; those commits carry a
`Co-Authored-By: Claude` line. Every working day has a
log in `docs/session-logs/`, written while the work happened: what was asked,
commands and counts, decisions, and what the model got wrong. Larger pieces of
work have a dated design doc in `docs/design/`. Three of them:

- [`20260528_NEW_ANALYSIS_CLAUDE.md`](docs/design/20260528_NEW_ANALYSIS_CLAUDE.md):
  a code review of the app at six weeks: 17 findings by severity, 9 marked
  fixed and 2 partly fixed, each with a note on the fix. The first critical
  finding was that API routes which spend OpenRouter credits were reachable on
  the public deploy.
- [`20260816_THE_JUDGE_THAT_RANKED_ITSELF.md`](docs/design/20260816_THE_JUDGE_THAT_RANKED_ITSELF.md):
  an LLM judge reviewing a round it had also competed in ranked its own wrong
  answer first, while holding the answer key.
- [`HOW_TO_GRADE_RESULTS.md`](HOW_TO_GRADE_RESULTS.md): the measurement traps
  found while grading 44 model-written coding pages from screenshots.

CI runs the typecheck, ESLint and the tests on every push
(`.github/workflows/ci.yml`).

## Doc map

| Doc | Read when… |
|---|---|
| `DOCUMENTATION.md` | always — the reference for this project |
| `AGENTS.md` / `CLAUDE.md` | always — modified-Next.js warning |
| `docs/DEPLOY_DETAILS.md` | deploying, publishing, env vars, the safety model |
| `docs/ABOUT_SCORING_AND_COMPARING_MODELS.md` | touching scoring, leaderboards, comparisons |
| `frontend/src/app/…/arena/ARENA_FEATURE_DOCUMENTATION.md` | modifying the Arena |
| `docs/design/20260801_CHINESE_IMAGE_MODELS_AND_SCRIPT_BACKED_PROVIDERS.md` | script-backed (`script/…`) image providers |
| `docs/design/20260619_*.md` | the car-identification vision challenge |
| `docs/design/20260428_*`, `docs/EXPANDING_TO_ALLOW_MORE_MANUAL_CHALLENGES.md`, `docs/RETRIEVE_ALL_OPENROUTER_MODELS.md` | historical design notes; partially outdated |
