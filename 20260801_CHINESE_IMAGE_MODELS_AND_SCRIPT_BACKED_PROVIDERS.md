# Chinese image models, and adding script-backed providers to the Arena

**Date:** 2026-08-02
**Trigger:** "I'm trying to create an arena prompt for image generation at
`/benchmarks/visual-generation/challenges/hedge-fund-cfo/arena` but it's very
weird. I don't see any Chinese models for image generation."

---

## TL;DR

Three separate problems, only one of which was the one originally suspected.

1. **OpenRouter genuinely has almost no Chinese image models.** Not a bug in this
   app. Its entire image catalog is 38 models; exactly one is Chinese.
2. **The `chinese` picker filter was silently returning nothing** on image
   challenges — it only knew the six *text* labs. Real bug, fixed.
3. **The Arena never rendered generated images at all**, for any provider. The
   plumbing existed as dead code. This was the actual blocker, and it was
   invisible until someone tried to run an image challenge.

Then, to fix the underlying gap, a **second provider** was added: `script/…`
model ids that shell out to local Python CLIs (fal.ai / Replicate) for models
OpenRouter doesn't carry.

---

## 1. Investigation

### 1.1 Is the local catalog filtering anything out?

No. The local `OpenRouterModel` table was compared against a live OpenRouter
fetch:

| Source | Image-output models |
|---|---|
| Local catalog (`GET /api/admin/models?outputModality=image`) | 40 |
| Live `GET /api/v1/models?output_modalities=all`, filtered | 40 |
| Live `GET /api/v1/images/models` (authoritative image list) | 38 |

(40 vs 38 = `openrouter/auto` and `openrouter/auto-beta`, which advertise
`text,image` but are routers, not image models.)

The sync had run the same morning. **Nothing was being dropped.**

### 1.2 So where are the Chinese image models?

They mostly aren't on OpenRouter. Of the 38 image models, exactly one is
Chinese: **`bytedance-seed/seedream-4.5`**.

- **Qwen has 53 models on OpenRouter and not one outputs images.** They are
  text, VL (image→text), TTS, ASR and embeddings.
- Tencent (Hunyuan), z-ai (GLM), StepFun, Baidu: text/VL only.
- Chinese labs *do* ship media on OpenRouter — but **video and speech**, not
  image: `alibaba/wan-2.6`/`2.7`, `bytedance/seedance-2.0`,
  `kwaivgi/kling-v3.0-pro`, `minimax/hailuo-3`, `qwen/qwen-audio-3.0-tts-plus`,
  `minimax/speech-2.8-hd`. Worth remembering if a video challenge type is ever
  added.

### 1.3 The real filtering bug

`CHINESE_VENDORS` in `arenaShared.ts` listed only the six LLM vendors
(`deepseek`, `qwen`, `z-ai`, `moonshotai`, `minimax`, `01-ai`). Chinese *media*
models ship under entirely different prefixes, so typing `chinese` in the picker
on an image challenge matched **zero models** — the one model that should have
matched is `bytedance-seed/…`.

**Fixed:** expanded to every Chinese vendor prefix in the feed (`alibaba`,
`baai`, `baidu`, `bytedance`, `bytedance-seed`, `inclusionai`, `kwaipilot`,
`kwaivgi`, `meituan`, `stepfun`, `tencent`, `xiaomi` added), and `vendorOf()`
now strips the leading `~` so router aliases (`~deepseek/…-latest`) classify
with their vendor.

### 1.4 A second reason Seedream was hard to spot

`STALE_MODEL_DAYS = 120` was tuned for text models, which re-list constantly.
Image models don't. **12 of the 40** image entries are older than 120 days and
get floated to the bottom of the picker with nothing typed — including *all* of
Flux 2, Seedream 4.5, GPT-5-Image and Gemini 2.5/3-Pro-Image. Nothing is hidden,
but on an image challenge the stale-sink pushes down roughly a third of the real
contenders.

Left as-is and documented; a per-challenge-type threshold is the fix if it
becomes annoying on camera.

### 1.5 The blocker nobody had hit yet

`RunResult.images` / `.audio` and the `mediaFromTurnArtifacts()` helper existed
in `arenaShared.ts` but were **dead code**:

- `runOne()` never read the run payload's output artifacts.
- `ResultColumn` only rendered `result.text`.

So *every* image challenge — Flux, Gemini-Image, anything — produced a column
reading "(no text returned)" with the generated image nowhere on screen, even
though it had been generated, uploaded to S3 and linked as an `Artifact` the
whole time.

**Root cause: a duplicated type.** `RunResult` was declared in *both*
`ArenaView.tsx` and `arenaShared.ts`. The copies drifted — the shared one grew
`images`/`audio` for media challenges, the ArenaView one never did — so media
had nowhere to land. `ArenaView` now re-exports the shared types instead of
redeclaring them (the same de-duplication `PRESET_LINEUP` got previously).

---

## 2. What was built: `script/…` models

### 2.1 Rationale

Since the app only ever runs locally in dev mode (admin-gated, 404s in prod),
the cheapest route to models OpenRouter doesn't carry is to shell out to the
standalone image-generation CLIs that already live in the spokesperson repo at
`[local path]\`, which
already talk to fal.ai and Replicate directly.

### 2.2 Models registered

| Picker id | Provider | Upstream model | Notes |
|---|---|---|---|
| `script/fal-z-image-turbo` | fal.ai | `fal-ai/z-image/turbo` | Alibaba Z-Image, fast/cheap |
| `script/fal-z-image-base` | fal.ai | `fal-ai/z-image/base` | Full model, 40 steps |
| `script/replicate-hidream-l1-fast` | Replicate | `prunaai/hidream-l1-fast` | HiDream-L1, Pruna-optimised |

All default to **1024×1024 square**.

### 2.3 Why the diff was small

Three existing behaviours made this cheap, and they're worth knowing before
changing any of it:

1. **`persistFirstTurn` is provider-agnostic.** It reads
   `result.images[].source`, hands it to `storeGeneratedImage` (which already
   understands `data:` URLs), uploads to S3 and links artifacts. So the adapter
   only had to return the **same `RunModelResult` shape** `runModel()` returns —
   nothing downstream needed a single change.
2. **Manual catalog rows need no picker changes.** `availableOnOpenRouter`
   defaults to `true`, so `isManual: true` rows appear in every picker
   automatically. And `db:sync-models`' retire sweep queries
   `where: { isManual: false }` — so a catalog refresh can **never** retire a
   model OpenRouter has never heard of.
3. **One interception point.** Both run routes already send image challenges
   down the blocking `runModel` path (the stream route branches on
   `modalities`), so routing is a single `isScriptModel(model)` test in each.

### 2.4 Architecture

```
POST /api/runs  (or /api/runs/stream)
  └─ isScriptModel("script/…")?
       ├─ yes → runScriptModel()            [src/lib/scriptModels.ts]
       │         └─ spawn(uv, ["run", script, ...args])   ← args ARRAY, no shell
       │              └─ parse "@@RESULT_JSON@@ {…}" line from stdout
       │                   └─ read files → data: URLs → InlineImage[]
       └─ no  → runModel() / runModelStream()             [OpenRouter, unchanged]
                                    │
                                    ▼
                    persistFirstTurn()  ← identical for both
                      └─ storeGeneratedImage → S3 → Artifact(turnId)
```

`spawn` is called with an **args array and no `shell: true`**. This is not
optional: challenge prompts are free text and routinely contain quotes,
newlines, `$` and `&` that would wreck a shell string.

### 2.5 Script standardisation

Rather than scrape the human-readable `Saved N file(s) to …` output (brittle),
an `--emit-json` flag was added to the Python CLIs. It leaves the existing log
untouched and prints one extra line last:

```
@@RESULT_JSON@@ {"ok":true,"provider":"fal","model":"fal-ai/z-image/turbo","images":[{"path":"…"}],"seed":1319893437,"duration_ms":4878}
```

The sentinel exists so the chatty progress output stays free to change without
breaking callers. On failure the script exits non-zero and emits
`{"ok":false,"error":"…"}`, so the Arena shows a real message instead of a bare
exit code. Emission is idempotent (first call wins), so a failure handler can't
double-print over an explicit earlier result.

---

## 3. Trade-offs accepted deliberately

Do not "fix" these by accident — they were chosen:

- **Hardcoded registry.** If fal or Replicate renames a model or changes a flag,
  `SCRIPT_MODELS` must be edited by hand. Nothing auto-discovers these. This is
  the accepted cost of reaching models OpenRouter doesn't carry.
- **Cost is an estimate, not a billed figure.** These providers return no cost
  field. It is `costPerImageUsd × images`. The catalog row deliberately carries
  **no** prompt/completion token price, so the Arena's token-based cost panel
  reports them as "without pricing data" rather than silently showing $0.
- **Token counts are always zero.** Neither provider reports usage.
- **Environment is load-bearing.** `FAL_KEY` / `REPLICATE_API_TOKEN` must exist
  in the process that runs `next dev`, and `uv` must be on its PATH. Overrides:
  `UV_BIN`, `IMAGE_SCRIPT_REPO_DIR`, `IMAGE_SCRIPT_TIMEOUT_MS` (default 300s).
  A missing key fails fast with a named error rather than a stack trace.

---

## 4. Verification

Not just typechecks — real generations end to end.

| Check | Result |
|---|---|
| `generate_image.py --emit-json`, failure path | `{"ok":false,…"prompt' is required"}`, exit 1 |
| `generate_image.py --emit-json`, real run | 1024×1024 PNG in 4.9s, seed captured |
| `generate_image_via_replicate_hidream.py`, bad `--resolution` | Clean alias-list error, exit 1 |
| `generate_image_via_replicate_hidream.py`, missing token | Named error, exit 1 |
| `generate_image_via_replicate_hidream.py`, real run | 1024×1024 PNG, 1.1 MB, 2.5s |
| `pnpm db:seed-script-models` | 3 new rows |
| `GET /api/admin/models?outputModality=image` | 40 → 43, script models rank 1–3 |
| `POST /api/runs` with `script/fal-z-image-turbo` | **HTTP 201** |
| → persisted run | `completed`, provider `fal`, resolved `fal-ai/z-image/turbo`, $0.006, 5792 ms |
| → artifact | `image/png`, 1 369 662 bytes, on S3, fetched back HTTP 200, on-prompt 1024×1024 |
| `POST /api/runs` with `script/replicate-hidream-l1-fast` | HTTP 500 with the actionable missing-token message (token not set in dev-server env) |
| `tsc --noEmit` | clean |
| `eslint` on changed files | clean (one pre-existing `<video>` warning, one pre-existing error in `ModelBrowserModal.tsx`, both untouched) |

---

## 5. Files changed

### `johanna-benchmarks`

| File | Change |
|---|---|
| `frontend/src/lib/scriptModels.ts` | **New.** Registry + `runScriptModel()` spawn adapter. |
| `frontend/scripts/seed-script-models.ts` | **New.** Upserts the registry as `isManual: true` catalog rows. |
| `frontend/package.json` | Added `db:seed-script-models`. |
| `frontend/src/app/api/runs/route.ts` | `isScriptModel` branch. |
| `frontend/src/app/api/runs/stream/route.ts` | `isScriptModel` branch (three-way with stream/blocking). |
| `…/arena/arenaShared.ts` | Expanded `CHINESE_VENDORS`; `vendorOf` strips `~`. |
| `…/arena/ArenaView.tsx` | Removed duplicated `RunResult`/`RestoredSession` (re-exports shared); `runOne` reads output artifacts; `ResultColumn` + `LargeResultModal` render images/audio. |
| `…/arena/page.tsx` | Session restore repopulates media by filtering artifacts on `turnId`. |
| `…/arena/ARENA_FEATURE_DOCUMENTATION.md` | New §8d and §8e. |

### `3D_SPOKESPERSON_PROJECTS`

| File | Change |
|---|---|
| `src_CMDLINE_UTILITIES/generate_image.py` | Added `--emit-json` (purely additive). |
| `src_CMDLINE_UTILITIES/generate_image_via_replicate_hidream.py` | **New.** HiDream-L1 CLI with friendly `--resolution`/`--speed-mode` aliases (the real enum values contain a unicode `×` and emoji) and `--emit-json`. No hardcoded token. |

---

## 6. Open follow-ups

1. **`REPLICATE_API_TOKEN` is not set as an environment variable.** HiDream will
   not run until it is set in the shell that starts `next dev`, followed by a
   restart. The other Replicate script only worked because of a hardcoded
   fallback token committed at
   `generate_image_via_replicate_nano_banana.py:125`, in a git-tracked file with
   a remote (`[account]/spokesperson-stuff` — private, GitHub API returns 404).
   That token has since been blanked in the working copy but is still in the
   commit history: **rotate it.**
2. **`pnpm db:publish-snapshot` has not been run.** The three `script/…` rows are
   local-only until it is. Publishing also makes the ids visible in the public
   catalog — harmless (the public site is view-only and can't run anything), but
   it is a visible change.
3. ~~**Consider a per-challenge-type `STALE_MODEL_DAYS`**~~ — **done 2026-08-03.**
   It's now `Record<PresetBucket, number>` (text/vision 120, image/audio 365) and
   `applyPickerFilter` takes the challenge's bucket; both call sites pass it.
   The §1.4 sink no longer applies to image challenges.
4. **Only three models registered.** fal also hosts Qwen-Image 2.0 (native
   2048×2048) and Hunyuan Image 3.0 if more Chinese coverage is wanted; both
   would be new registry entries plus a script, following the same pattern.
