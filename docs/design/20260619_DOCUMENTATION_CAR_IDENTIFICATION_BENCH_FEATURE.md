# Car-Identification Benchmark & the "Arena" fan-out feature

**Date:** 2026-06-19
**Status:** working end-to-end, verified through the real app.
**Author context:** built in one session to support recording LLM-comparison
YouTube videos.

This doc captures *what* we built and *why*, plus the decisions and loose ends,
so work can be resumed cold later.

---

## 1. Why this exists

The owner records tech videos comparing LLMs. The first planned episode: ride
around a Walmart lot filming parked cars, grab a random frame, and ask several
multimodal models to identify each car (make / model / approx year / approx used
price). For the video to look legit (not cherry-picked or edited), the workflow
must be **slick and uncut**:

- grab a frame straight from footage (no save-to-disk → re-upload dance),
- send the **same** prompt + image to **N models at once**,
- watch answers stream in side by side,
- show provenance so viewers trust the results weren't faked.

The repo was already an LLM benchmark platform (Next.js 16, Prisma 7 + libSQL,
OpenRouter via the OpenAI SDK) with challenges/runs/compare/scoring. It had
**no image-input path** and **no multi-model fan-out** — that's what we added.
The feature is intentionally generic: any video/topic/prompt works, car ID is
just the first use.

---

## 2. What we built (feature list)

1. **Vision (image input) support** — models can now receive an image with the
   prompt, not just text.
2. **`vision` challenge type** — distinct from `image` (which means image
   *generation*). The model picker filters to models that **accept image input
   and emit text**.
3. **The Arena** — a purpose-built, admin-only recording page:
   - load a local video, scrub, **Grab frame** / **🎲 Random frame** (canvas),
     frame-step controls (±1 / ±20 frames, configurable fps), or drop in a still;
   - pick models (inline list, a one-click **Preset lineup**, or a rich
     **Browse** modal);
   - **Run on all** → parallel fan-out → result columns stream in live;
   - per-column metrics, provenance "verify" link, and a **token breakdown
     incl. reasoning tokens**;
   - **click a result to view it large** (TV-legible);
   - **Retry failed** re-runs only the columns that errored.
4. **Full usage capture** — reasoning + cached + total tokens surfaced in the
   Arena and on the run-detail page.
5. **Higher token caps** — defaults/ceilings raised so verbose + reasoning-heavy
   answers don't truncate.
6. **Auto-resampling** — frames/stills are downscaled client-side before upload.
7. **Friendlier errors** — upstream 429/404/402/etc. become readable messages.
8. **OpenRouter vision-model report** — `docs/design/20260619_CAR_ID_VISION_MODELS.md`
   (live catalog pull, pricing, recommended lineup, real test results).

---

## 3. How to use it

Created in the dev DB during the session (via the API, so same DB the app uses):

- **Benchmark:** "Vision & Perception" — slug `vision-perception`
  (id `cmqlrlf8y0000gwundizjdsld`).
- **Challenge:** "Car Identification" — slug `car-identification`, type `vision`
  (id `cmqlrlls50001gwunitc8cgo8`), with a tuned opening prompt and subjective
  scoring.

Open the Arena (admin/dev only):

```
/benchmarks/vision-perception/challenges/car-identification/arena
```

There's also a purple **"Open Arena (fan-out)"** button on every automatic
challenge's detail page.

Default model lineup (`PRESET_LINEUP` in `ArenaView.tsx`): GPT-5.5,
Claude Opus 4.8, Gemini 3.5 Flash, Qwen3.7 Plus, MiniMax M3.

---

## 4. Architecture & key decisions

### Fan-out = parallel `POST /api/runs`, one real Run per model
Rather than a bespoke endpoint, the Arena fires **N parallel POSTs to the
existing `/api/runs`**, each creating a real persisted `Run`. Why:
- every result flows into the existing **compare / leaderboard** views;
- provenance (`openrouterId`, `providerName`, `resolvedModel`) is captured per
  run for free;
- the live "streaming" effect is just independent fetches resolving on their own;
- it's reusable for any future topic with zero new backend.

Each model run is synchronous server-side (awaits OpenRouter). There is **no
server-side concurrency cap** — fine for ~5–10 models from a single operator.

### Frame handling: grab in-browser → upload once → fan out
The video never leaves the machine. The grabbed frame (canvas → JPEG) is
**uploaded once to S3** (reusing `uploadFileViaMultipart`), and the resulting URL
is sent to all models. OpenRouter accepts both `https` URLs and data URLs; the
app supports either, but the Arena uses the S3 URL to keep payloads/DB small.

### Auto-resample is client-side canvas, not ffmpeg
`drawScaledToFrame()` caps the long edge at `MAX_FRAME_EDGE = 1536` and
re-encodes JPEG q0.9. Applies to both video frames and uploaded stills. No
server dependency; trims cost, latency, and per-image tokens with no real
accuracy loss for ID tasks.

### Reasoning/cached tokens: derived from `rawResponse`, NOT new columns
We deliberately **did not migrate the schema**. The full completion (including
`usage.completion_tokens_details.reasoning_tokens` and
`usage.prompt_tokens_details.cached_tokens`) is already persisted per turn in
`Turn.rawResponse`. We extract on read:
- `extractUsage()` / `usageFromRaw()` in `src/lib/openrouter.ts`;
- the run-detail page aggregates across turns;
- `/api/runs` also returns a compact `latestUsage` for live Arena display.

**If** you later need to query/aggregate reasoning tokens at scale, add
`reasoningTokens` / `cachedInputTokens` columns to `Turn` + `Run` and a Prisma
migration (the repo uses standard `prisma migrate dev` against
`DATABASE_URL=file:./dev.db`).

### Input image stored as an artifact
`/api/runs` saves each input image as a run-level `Artifact` with
`metadata = {"role":"input"}` (type `image`), up front, so the frame is
preserved even if the completion fails.

### Token caps
`MAX_OUTPUT_TOKENS_CEILING` 32k → **64k**; default 4096 → **8000**. Arena default
8000, input max 64000. Verified necessary: a Gemini run spent **2,143 hidden
reasoning tokens**; the old 1,500 cap truncated answers.

---

## 5. Files touched

**New**
- `frontend/src/app/benchmarks/[slug]/challenges/[cSlug]/arena/page.tsx` — server page (admin-gated).
- `frontend/src/app/benchmarks/[slug]/challenges/[cSlug]/arena/ArenaView.tsx` — the whole Arena UI.
- `frontend/src/app/benchmarks/[slug]/challenges/[cSlug]/arena/ModelBrowserModal.tsx` — rich model picker.
- `frontend/scripts/_explore-vision.ts` — throwaway utility: pulls + filters the live vision catalog → `_vision-models.json`.
- `docs/design/20260619_CAR_ID_VISION_MODELS.md` — model report.
- `docs/design/20260619_DOCUMENTATION_CAR_IDENTIFICATION_BENCH_FEATURE.md` — this file.

**Changed**
- `frontend/src/lib/openrouter.ts` — `inputImages` on `RunModelParams`; multimodal
  content array; `extractUsage`/`usageFromRaw`/`UsageDetails`; reasoning/cached/total
  on `RunModelResult`; ceiling/default raised.
- `frontend/src/app/api/runs/route.ts` — accept `inputImageUrls`; persist input
  artifact; pass images to `runModel`; default maxTokens 8000; return `latestUsage`
  and `upstreamStatus`/`code` on error.
- `frontend/src/components/ModelPickerModal.tsx` — `modalityFilters()` supports
  `vision` (input=image, output=text); sends `inputModality`.
- `frontend/src/app/benchmarks/[slug]/challenges/new/page.tsx` + `.../edit/page.tsx`
  — `vision` added to type list.
- `frontend/src/app/benchmarks/[slug]/challenges/[cSlug]/page.tsx` — Arena button.
- `frontend/src/app/benchmarks/[slug]/runs/[id]/page.tsx` — reasoning/cached
  MetaCards; pass per-turn usage.
- `frontend/src/app/benchmarks/[slug]/runs/[id]/TurnsSection.tsx` — per-turn token
  breakdown.

---

## 6. Verified / test results

- **Standalone fan-out** (5 models, real OpenRouter) on the sample frame: all
  identified cars; agreed on Honda CR-V (2023+) and Hyundai Elantra; total ~$0.12.
- **Through the app** (`/api/runs` with the frame): Gemini 3.5 Flash correctly
  ID'd the CR-V; `latestUsage` returned `reasoningTokens: 2143`; input image saved
  as `{role:"input"}` artifact; finished cleanly at the 8k cap; test run deleted.
- **Field paths confirmed** via a usage probe: `completion_tokens_details.reasoning_tokens`
  and `prompt_tokens_details.cached_tokens` exist on OpenRouter usage.
- `tsc --noEmit` clean; Arena + challenge pages compile and return 200 in dev.

Refresh the catalog any time with `pnpm db:sync-models` (or run
`scripts/_explore-vision.ts`). Models change weekly — never trust IDs from memory.

---

## 7. Known limitations / follow-ups

- **Vision picker shows image-gen models** that happen to accept image input
  (e.g. `openai/gpt-5.4-image-2`). The preset avoids them; don't hand-pick them
  for ID. Could add an "exclude image-output" filter.
- **Frame stepping** nudges `currentTime` by `frames/fps`; not frame-accurate for
  VFR footage or keyframe-only seeks. `requestVideoFrameCallback` would be exact.
- **Model id drift**: `z-ai/glm-5v-turbo` 404'd in testing — verify GLM-V's real
  id via Browse / `db:sync-models`.
- **Reasoning tokens** are derived, not stored as columns (see §4) — fine for
  display, not for DB-level aggregation/sorting.
- **No streaming** of model output — columns appear when each run completes, not
  token-by-token. Good enough for the "race" effect; true streaming is a future lift.
- **Non-Arena runs** with huge images aren't server-side resampled (only the
  Arena resamples client-side).

### Candidate next steps
- "Re-run this exact frame" button (reuse the last frame + lineup).
- **Disagreement highlighter** across columns (great video moment).
- Show the **raw request JSON** in-app as extra "not cheating" proof.
- Wire the Arena results into the subjective scoring flow for a recurring series.
- Optional server-side resample for ingested/large images.

---

## 8. Environment notes

- Admin mode is **on in dev** (`NODE_ENV !== production`); Arena + mutating
  routes 404 on the public deploy via `adminGate()`.
- DB: `DATABASE_URL=file:./dev.db` locally; published to Turso separately
  (`pnpm db:deploy-turso` / `db:publish-snapshot`).
- Frame uploads need S3 (`/api/uploads/*`, AWS creds in `.env`).
- `OPENROUTER_API_KEY` required for runs.
