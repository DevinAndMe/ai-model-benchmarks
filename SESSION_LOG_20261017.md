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
