# Vision Models for the Car-Identification Benchmark

> Generated 2026-06-19 from a **live** pull of the OpenRouter catalog
> (`GET /api/v1/models?output_modalities=all`). Don't trust model IDs from
> memory — they change weekly. Re-run `scripts/sync-openrouter-models.ts` (or the
> throwaway `scripts/_explore-vision.ts`) to refresh.

**Catalog snapshot:** 428 total models, **166** of which accept **image input and
return text** (the set we care about — vision understanding, *not* image
generation). This report curates the newest / most popular / most-discussed of
those for a "identify the cars in this frame" benchmark.

Pricing below is normalized to **USD per 1M tokens** (`in` = prompt, `out` =
completion). OpenRouter quotes per-token; multiply by 1,000,000.

---

## TL;DR — recommended 5-model lineup for the video

A balanced slate: three Western frontier labs + two Chinese challengers (the
"do they hold up?" angle), spanning a 25× price range.

| # | Model | ID | In $/M | Out $/M | Why it's on the list |
|---|-------|----|-------:|--------:|----------------------|
| 1 | **GPT-5.5** | `openai/gpt-5.5` | 5.00 | 30.00 | OpenAI frontier; most name-recognition on camera |
| 2 | **Claude Opus 4.8** | `anthropic/claude-opus-4.8` | 5.00 | 25.00 | Anthropic frontier; most disciplined about confidence |
| 3 | **Gemini 3.5 Flash** | `google/gemini-3.5-flash` | 1.50 | 9.00 | Google; fastest of the bunch, cheap, very thorough |
| 4 | **Qwen3.7 Plus** | `qwen/qwen3.7-plus` | 0.32 | 1.28 | Alibaba (🇨🇳); the strong-and-cheap story |
| 5 | **MiniMax M3** | `minimax/minimax-m3` | 0.30 | 1.20 | MiniMax (🇨🇳); cheapest, the "underdog" |

**Popular swaps / alternates:**
- **xAI Grok 4.3** (`x-ai/grok-4.3`, $1.25/$2.50) — big with the tech-YouTube crowd; cheap.
- **Gemini 3.1 Pro** (`google/gemini-3.1-pro-preview`, $2/$12) — Google's frontier vision if you want Pro over Flash.
- **Kimi K2.6** (`moonshotai/kimi-k2.6`, $0.67/$3.50) — Moonshot 🇨🇳, very popular in benchmark discourse.
- **GPT-5.4** (`openai/gpt-5.4`, $2.50/$15) — half the price of 5.5, still frontier.

> **Stable vs. pinned IDs:** the `~`-prefixed aliases (`~anthropic/claude-opus-latest`,
> `~google/gemini-pro-latest`, etc.) always redirect to the newest in a family —
> convenient, but for a benchmark you want **pinned** IDs (like the table above)
> so results stay reproducible and you can tell viewers exactly what ran.

---

## ✅ Live end-to-end test (your sample frame)

I ran your `cars-in-parkinglot.png` (3.18 MB) against all 5 lineup models **in
parallel** with the prompt *"identify as many cars as possible… make, model,
approximate year, approximate used price… number each car."* Every model received
the image and returned a real identification — **the vision path works.**

| Model | Latency | Cost | Tokens (in/out) | Finish | Notes |
|-------|--------:|-----:|----------------:|--------|-------|
| Gemini 3.5 Flash | **3.9 s** | $0.0151 | 1120 / 1496 | ⚠️ `length` | Fastest, but truncated — needs a higher token cap |
| GPT-5.5 | 3.6 s | $0.0545 | 2259 / 1439 | `stop` | Most structured; 14 cars w/ confidence + price ranges |
| Claude Opus 4.8 | 7.4 s | $0.0388 | 2429 / 1066 | `stop` | Most disciplined; flags low-confidence guesses honestly |
| Qwen3.7 Plus 🇨🇳 | 4.4 s | $0.0067 | 1812 / 4787 | `stop` | Lots of reasoning tokens; solid IDs, cheap |
| MiniMax M3 🇨🇳 | 8.2 s | **$0.0020** | 2531 / 1024 | `stop` | Cheapest by far; more speculative on background cars |

**Total cost for one 5-model fan-out: ~$0.12.** A whole video of ~20 frames would
run well under $5.

### Accuracy spot-check (ground truth I can see in the frame)
The two clear foreground cars are a **silver Honda CR-V (current gen, ~2023+)**
and a **silver Hyundai Elantra**, plus a red sedan and a black pickup.

- **Honda CR-V** → *all five* nailed it, 2023–2025. 👍
- **Hyundai Elantra** → GPT, Claude, Qwen, MiniMax all got "Hyundai Elantra"
  (years ranged 2011–2020 — genuine disagreement). Gemini truncated before reaching it.
- **Black pickup** → unanimous "Ford F-150."
- **Red foreground sedan** → real disagreement: Genesis Coupe (GPT) / Fusion (Claude) /
  Elantra (Qwen, MiniMax). Good on-camera "models disagree!" moment.
- MiniMax got more adventurous on the blurry back row (guessed BMW, Mazda CX-5);
  Qwen occasionally muddled left/right positions but kept IDs sound.

**Takeaways for the app:**
1. Set **`max_tokens` ≥ 3000** for this task — Gemini and others are verbose and will truncate at 1500.
2. Temperature **0.3** gave focused answers; keep it low.
3. Asking models to **number each car + give a confidence level** makes side-by-side comparison far cleaner — bake that into the challenge prompt.

---

## Full candidate tables

### 🇺🇸🇪🇺 Western frontier & mid-tier (vision)

| Model | ID | In $/M | Out $/M | Ctx | Added |
|-------|----|-------:|--------:|----:|-------|
| GPT-5.5 | `openai/gpt-5.5` | 5.00 | 30.00 | 1.05M | 2026-04-24 |
| GPT-5.5 Pro | `openai/gpt-5.5-pro` | 30.00 | 180.00 | 1.05M | 2026-04-24 |
| GPT-5.4 | `openai/gpt-5.4` | 2.50 | 15.00 | 1.05M | 2026-03-05 |
| GPT-5.4 Mini | `openai/gpt-5.4-mini` | 0.75 | 4.50 | 400K | 2026-03-17 |
| GPT-5.4 Nano | `openai/gpt-5.4-nano` | 0.20 | 1.25 | 400K | 2026-03-17 |
| Claude Opus 4.8 | `anthropic/claude-opus-4.8` | 5.00 | 25.00 | 1M | 2026-05-27 |
| Claude Opus 4.8 (Fast) | `anthropic/claude-opus-4.8-fast` | 10.00 | 50.00 | 1M | 2026-05-27 |
| Claude Fable 5 | `anthropic/claude-fable-5` | 10.00 | 50.00 | 1M | 2026-06-09 |
| Claude Sonnet 4.6 | `anthropic/claude-sonnet-4.6` | 3.00 | 15.00 | 1M | 2026-02-17 |
| Claude Haiku (latest) | `~anthropic/claude-haiku-latest` | 1.00 | 5.00 | 200K | alias |
| Gemini 3.5 Flash | `google/gemini-3.5-flash` | 1.50 | 9.00 | 1.05M | 2026-05-19 |
| Gemini 3.1 Pro (preview) | `google/gemini-3.1-pro-preview` | 2.00 | 12.00 | 1.05M | 2026-02-19 |
| Gemini 3.1 Flash Lite | `google/gemini-3.1-flash-lite` | 0.25 | 1.50 | 1.05M | 2026-05-07 |
| Grok 4.3 | `x-ai/grok-4.3` | 1.25 | 2.50 | 1M | 2026-04-30 |
| Grok 4.20 | `x-ai/grok-4.20` | 1.25 | 2.50 | 2M | 2026-03-31 |
| Mistral Medium 3.5 | `mistralai/mistral-medium-3-5` | 1.50 | 7.50 | 262K | 2026-04-30 |
| Mistral Small 4 | `mistralai/mistral-small-2603` | 0.15 | 0.60 | 262K | 2026-03-16 |

### 🇨🇳 Chinese models (the "do they hold up?" angle)

| Model | ID | In $/M | Out $/M | Ctx | Lab |
|-------|----|-------:|--------:|----:|-----|
| Qwen3.7 Plus | `qwen/qwen3.7-plus` | 0.32 | 1.28 | 1M | Alibaba |
| Qwen3.6 Plus | `qwen/qwen3.6-plus` | 0.325 | 1.95 | 1M | Alibaba |
| Qwen3.6 Flash | `qwen/qwen3.6-flash` | 0.19 | 1.13 | 1M | Alibaba |
| Qwen3.5 397B A17B | `qwen/qwen3.5-397b-a17b` | 0.385 | 2.45 | 256K | Alibaba |
| MiniMax M3 | `minimax/minimax-m3` | 0.30 | 1.20 | 1.05M | MiniMax |
| Kimi K2.6 | `moonshotai/kimi-k2.6` | 0.67 | 3.50 | 262K | Moonshot |
| Kimi K2.5 | `moonshotai/kimi-k2.5` | 0.375 | 2.03 | 262K | Moonshot |
| Step 3.7 Flash | `stepfun/step-3.7-flash` | 0.20 | 1.15 | 256K | StepFun |
| Seed 2.0 Lite | `bytedance-seed/seed-2.0-lite` | 0.25 | 2.00 | 262K | ByteDance |
| Seed 2.0 Mini | `bytedance-seed/seed-2.0-mini` | 0.10 | 0.40 | 262K | ByteDance |
| MiMo V2.5 | `xiaomi/mimo-v2.5` | 0.14 | 0.28 | 1.05M | Xiaomi |

### 🆓 Free vision options (rate-limited, good for rehearsal takes)

| Model | ID | Notes |
|-------|----|-------|
| Gemma 4 31B | `google/gemma-4-31b-it:free` | Google open weights, multimodal |
| Gemma 4 26B A4B | `google/gemma-4-26b-a4b-it:free` | MoE, fast |
| Nemotron 3 Nano Omni | `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` | NVIDIA omni-modal |
| Nex-N2-Pro | `nex-agi/nex-n2-pro:free` | Qwen3.5-based agentic MoE |

---

## Notes & caveats for the benchmark

- **Image pricing nuance:** most models fold the image into prompt tokens (so a
  big frame just inflates `in` tokens). Only **Gemini** lists a separate per-image
  line (`image` ≈ same rate as prompt tokens). High-res frames cost more
  everywhere — consider **downscaling frames to ~1024–1536px** before sending to
  cut cost/latency with negligible accuracy loss for car ID.
- **Exclude image-*generation* models** from this benchmark even though they accept
  image input: `google/gemini-3-pro-image` (Nano Banana Pro), `google/gemini-3.1-flash-image`,
  `openai/gpt-5.4-image-2`. They're tuned to *edit/generate*, not *describe*.
- **`finish_reason: "length"`** means the answer was cut off (token cap hit), not
  that the model finished. Watch for it in the UI and surface it — a truncated
  answer is not a fair comparison.
- **Reasoning models burn output tokens silently:** Qwen produced 4,787 completion
  tokens for a ~1,800-token answer because of hidden reasoning. Factor that into
  cost expectations even for "cheap" models.
- **Reproducibility:** pin model IDs (avoid `~…latest`), record `openrouter id`,
  `provider`, and `resolved model` per run (the app already captures all three) so
  your "I'm not cheating" overlay can link straight to the generation.
