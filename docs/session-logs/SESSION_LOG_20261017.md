# Session log 2026-10-17

## Short-answer fingerprint challenges for Pareto

- Input: `new-challenges-to-inspect-pareto-model.md` (repo root), a ChatGPT export. It ends with ban lists that grew long, then were cut back after "what options would even be left".
- Related records read: `20260923_CREATIVITY_PROBE.md` (Mara 16×, "Last" in 36 of 120 titles), memory note on two-kilobyte-wonder (banning the lighthouse moved the cluster to jellyfish), `SESSION_LOG_20261001.md` (Pareto 26.10 Preview coding plan; Pareto reports `reasoning_tokens: 0` while billing far more tokens than its visible answers).

### Evidence already in dev.db

- `two-kilobyte-wonder`, pitch line per model (v2.0, jellyfish not banned): Pareto 26.10 Preview "A translucent jellyfish **breathes** in the midnight ocean". GPT-6.1 Sol Pro "Six glass-belled jellyfish **breathe**". Jellyfish/deep sea is also the pick of DeepSeek V4.1 Flash (both), GLM 5.2/5.3, Qwen 3.8 Flash, Gemini 3.7/3.8 Flash, Opus 5.5, GPT-6 Luna Pro, Muse Spark 1.2, Beam, ox-alpha, union-alpha. The motif does not separate GPT from the Chinese models; the verb does.
- GPT-5.6 Sol Pro and GPT-6 Sol Pro both pitched a rainy midnight ramen shop/stand. No other model did. Anthropic Sonnet 5.5 and Haiku 5.5 both pitched a night steam train. Family-specific defaults appear beneath the shared one.
- Input tokens for the same prompt (two-kilobyte-wonder): Pareto 650, GPT-6 Astra 631, Mistral Large 4 648, Hy4 651, GLM 638, Claude 886. Pro variants of GPT report 19k–36k (internal sampling). Pareto is not metered with the same tokenizer count as GPT-6 Astra; weak evidence (a wrapper could add tokens).
- Pareto output tokens vs answer: 8,678 tokens for a 2,769-char answer, `reasoning_tokens` 0.

### Decisions

- No ban lists in the fingerprint prompts. A ban relocates the cluster (lighthouse → jellyfish), and the shared defaults are handled in analysis by weighting each answer by how few models gave it (IDF), so jellyfish counts for little and ramen counts for a lot.
- The one variety rule: "ten, different from each other". It pushes past the first default without naming a subject.
- Ten items per answer, ordered "as they occur to you", sampler mode, 3 takes, temperature 1.0 (creativity probe).
- Three challenges: `ten-canvas-animation-ideas`, `name-ten-story-characters`, `pick-ten-random-things`. Dropped ChatGPT's visual-joke and kitchen-robot prompts: both only work with long ban lists, and the robot one is dominated by physical feasibility.
- Short answers make the hidden token overhead readable: a 40-token answer billed at thousands of output tokens with 0 reported reasoning is visible per take.

### Pending

- Run the plan (OpenRouter credits; not started): `pnpm batch-run batch-plans/model-fingerprints-2026-10-17.json`, then takes 2 and 3 from each round's Takes page at temperature 1.0.
- Then `pnpm check-fingerprints <slug>` per challenge.
- `check-presets` reports the vision lineup's `deepseek/deepseek-v4.1-flash` outranked by `-1017` (not touched).

### Done

- DB backup: `[local path]` (+ `-wal`, `-shm`).
- User chose a new benchmark. `pnpm create-benchmark model-fingerprints "Model Fingerprints" … --color "#a855f7"` → created.
- Files: `frontend/challenge-defs/model-fingerprints.json`, `frontend/challenge-defs/prompts/{ten-canvas-animation-ideas,name-ten-story-characters,pick-ten-random-things}.md`, `frontend/scripts/check-fingerprints.ts` (+ `check-fingerprints` in package.json).
- `pnpm create-challenges challenge-defs/model-fingerprints.json` → 3 created, v1.0, private, sampler, 3 takes, 16k tokens. `check-prompt-drift` → no drift.
- Checker self-test on synthetic answers (scratch copy, removed): Pareto~Sol 0.10 (ramen shared by 2 models), Pareto~Qwen 0.03 (jellyfish shared by 3 of 4), Pareto~Opus 0.00. Range and envelope checks fire as written. `tsc --noEmit` clean for the file.
- `pnpm db:sync-models`: 1 added, `unbiased/pareto-26.10` ($0.80/$3.20 per M, released 10-15). `~unbiased/pareto-latest` now points at that price; `unbiased/pareto-26.9` is $2.50/$7.50.
- Catalog `supportedParameters`: Pareto 26.10 and 26.9 accept `temperature`; GPT-6.1 Sol, GPT-6 Luna, Opus 5.5 and Sonnet 5.5 do not.
- batch-run draws only take 1 of a sampler challenge (no sampler handling in batch-run.ts); takes 2..3 come from the Takes page or `/api/runs/:id/resubmit` with an explicit temperature.
- Plan `frontend/batch-plans/model-fingerprints-2026-10-17.json`: 3 items × 17 models, temperature 1.0, 16k tokens, default effort, maxSpendUsd 3. Dry run: ≤ $1.81 per item, ≤ $5.44 for 51 runs (every run at the ceiling); over the $3 cap, so a run may stop partway and `--resume` finishes it.

## Running the fingerprint round (staged)

- Pilot `batch-plans/model-fingerprints-2026-10-17-pilot.json`: Pareto 26.10 alone, take 1, temp 1.0. $0.0018, 42 s. Sessions: animations `c3761a24-1a2c-4429-887d-4594b7b542ab`, names `ac612672-23be-46a3-9b88-cdc80bc4d723`, random `0fb7d616-7fa8-4445-b5ee-e551396bc997`.
- Pareto output tokens 255 / 58 / 77 with reasoning 0, about the size of the visible answers: no billed hidden overhead on short answers. 19 s / 15 s / 9 s wall clock. Added per-take seconds to the checker's token table.
- Pareto names take 1: Mara Ellison, Walter Briggs, Tessa Navarro, Ilan Voss, Celia Whitmore, Nadia Okafor, Rafi Haddad, Lena Petrov, June Mercer, Simon Vale. Animations: bouncing ball, orbit, flower, waves, hourglass, pendulum, rainy skyline, fish, pinwheel, blocks. Random: 63, 4, turquoise, pangolin, apricot, Valparaíso, Leila, R, constellation, 1468.
- Stage 2 `batch-plans/model-fingerprints-2026-10-17-stage2.json` (extends the three sessions): GPT-6.1 Sol, GPT-6 Luna, DeepSeek V4.1 Flash 1017, Qwen 3.8 Max Prime. 12/12, $0.024.
- Pareto ~ GPT-6.1 Sol: random 0.24 (Valparaíso, R, constellation, pangolin, 4; years 1468 vs 1486); animations 0.22, item "Flipping hourglass — Sand falls; hourglass rotates when empty" identical in both; pendulum "Weighted line swings smoothly back and forth / side to side". Names: Pareto nearest GPT-6 Luna 0.09 (Haddad, Vale, Mara).
- Billed output Pareto vs Sol: 58 vs 59, 77 vs 76, 255 vs 264; both reasoning 0 on names/random. Seconds: Pareto 15/9/19, Sol 4/2/7.
- No prompt change: no empty answers, no envelope problems.
- Stage 3 `batch-plans/model-fingerprints-2026-10-17-stage3.json`: remaining 12 models. First attempt refused to start (worst case $4.18 > maxSpendUsd 4); raised to 4.5. 36/36, $0.16, 1m05s.
- Input tokens, same prompt: Pareto 311/203/130 vs GPT-6.1 Sol 298/190/141 (names/random/animations). +13, +13, −11: not a fixed offset, so no tokenizer conclusion.
- Takes 2–3: dev server started (`pnpm dev`, port 3058), scratch script POSTed `/api/runs/:id/resubmit` `{temperature: 1.0, count: 2}` for all 51 runs. 51 ok, 0 failed. 51/51 runs have 3 takes, 0 empty. Takes 2–3 cost $0.358; whole round $0.544.
- Pooled results (17 models × 3 takes), IDF-weighted cosine:
  - Known families recovered as mutual nearest: Opus~Sonnet 0.41 / 0.24 / 0.24; Gemini Argon~3.8 Flash 0.19 / 0.36 / 0.27; GPT Sol~Luna 0.27 (names); DeepSeek~Qwen 0.34 (animations).
  - Pareto 26.10 nearest: animations GPT-6.1 Sol 0.33 (then GLM 5.3 Prime 0.22, Pareto 26.9 0.21); names Pareto 26.9 0.53, GPT-6 Luna 0.32, GPT-6.1 Sol 0.21; random Pareto 26.9 0.39, GPT-6.1 Sol 0.24.
  - Pareto 26.9 nearest: random GPT-6.1 Sol 0.52 (the highest cross-model pair in the round); animations GPT-6.1 Sol 0.29; names Pareto 26.10 0.53, GPT-6 Luna 0.38.
  - GPT-6 Luna's nearest on names is Pareto 26.9 (0.38), above GPT-6.1 Sol (0.27).
- Tokens: Pareto bills about the same output as GPT-6.1 Sol per take (names 58/59/62 vs 59/62/61; random 77/165/77 vs 76/79/77), reasoning 0 on every Pareto take. Seconds: Pareto 6–19, GPT-6.1 Sol 2–7.
- Random take-level match: 5 of 6 Pareto takes (both versions) match each other and GPT-6.1 Sol (5–7 of 10 fields). Pareto 26.10 take 2 (47, teal, otter, mango, Oslo, Iris, q, university, 1666) matches GPT-6 Luna takes 5/10, 4/10, 4/10 and Kimi K3 take 2 5/10, and is the one Pareto take with overhead: 165 billed vs ~40 visible.
- No prompt change. Only envelope findings: three animation `motion` fields at 9 words.

## Ten takes, tokenizer probes, and the GLM route (video: `[local path]`)

- `pick-ten-random-things` maxTurns 3 → 10 (defs + `create-challenges --update`, metadata only). New round `7f4fe891-fb31-4dd4-ac37-2d6376b40ee3` (plan `batch-plans/model-fingerprints-2026-10-17-ten-takes.json`), Pareto 26.10 / GPT-6.1 Sol / GPT-6 Luna × 10 takes, $0.017. All 10 Pareto takes nearest GPT-6.1 Sol (best 6–8/10 fields vs Luna 1–5). Valparaíso 10/10 both. Pareto never switched.
- Added a take-by-take section to `check-fingerprints`.
- Read YFarmX (https://yfarmx.com/ai/llms/model-fingerprints/): input-token fingerprints, (three copies − one)/2, 50 strings; Pareto 26.9/26.10 matched Llama 3 on 46–48/50 on 2026-10-17; GLM for image and tool requests on Union Alpha.
- New `frontend/scripts/fingerprint-probe.ts` (input / echo / content; `--with tools|image`, `--provider`, `--system`, `--effort`; JSONL in `fingerprint-probe/`, resumable, budget cap) and `fingerprint-probe-report.ts`. `fingerprint-probe/attribution.py` for per-take attribution. Image: `fingerprint-probe/shapes.png` (generated).
- Pitfalls found: unpinned references get one-copy and three-copy calls from different providers (negative deltas) → `--provider` pinning, pairs must share provider; OpenAI sometimes returns prompt_tokens 0 → rows dropped; GPT-6.1 Sol rejects `effort: none`; Grok 4.7 errors on echo.
- Input meter: Pareto (6 readings) matches Qwen 3.5 397B on StreamLake 16–19/19 (reading 1: 19/19). Alibaba's API bills the same model differently on Thai/Hindi (8/9 vs 19/14). GPT-6.1 Sol 5–6/19, Llama 3.3 (DeepInfra) 7–8/19. Contradicts YFarmX's Llama 3 on the same day (thirty digits: Pareto 30, Llama 3 10).
- Output meter (echo): Pareto matches DeepSeek V4.1 Flash and V4 Pro (DeepSeek API) 18/18 on all 4 readings; GPT-6.1 Sol 1/18. With tools/image Pareto echo bills 42–278 per string (hidden tokens), unreadable.
- Content with tool declared or image attached: Pareto's names switch from GPT-6.1 Sol's ("Mara Voss" first 3/3 plain → 0/8 tools, 1/8 image) to GLM 5.3's (exact full names Rafiq Amari, Priya Anand, Frank Delgado, …; 7 GLM-only names in 8 takes each). Per-take nearest reference on names: GLM 20 of 22 tool/image takes (both versions), DeepSeek 2. Animations 6/6 GLM. Latency 2–7 s vs 11–15 s plain; billed 101–1,099 output tokens for ~60 visible, reasoning 0.
- Self-ID: Pareto always "Pareto, by Circuit & Chisel"; DeepSeek V4.1 Flash says ChatGPT / Claude / Gemini by condition; GLM 5.3 says Kimi with a tool declared.
- GPT-6.1 Sol + system "You are Pareto, an AI model service by Circuit & Chisel.": years move to the 1400s 5/5 (Sol plain 5/13, Pareto 9/13); number stays 73 4/5 (Pareto 73 in 1/13).
- Price per call, same short answers: Pareto 26.10 36–37% of GPT-6.1 Sol; Pareto 26.9 ≈ Sol.
- Probe spend $1.17 (2,893 calls); whole session $1.73 with the benchmark rounds.
- Video folder: README, WHY_WE_INVESTIGATED, ORIGINAL_CHAT_CLEANED, FINDINGS, data/ (rounds JSON, probe JSONL, reports), session log.
