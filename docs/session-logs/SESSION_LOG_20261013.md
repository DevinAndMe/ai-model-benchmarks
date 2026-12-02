# Session log 2026-10-13

## ScaleDown models (new on OpenRouter today)

Source: `frontend/openrouter-model-lineup-changes/20261013-0826.md` lists two new models,
`scaledown/summarize` and `scaledown/extract`.

- ScaleDown (scaledown.ai) builds small single-task models for compression, summarization,
  extraction and classification. The launch thread claims 15x lower cost, 63x faster and 5.1% more
  accurate than GPT-5.4 Mini. Those numbers are self-reported.
- OpenRouter pricing is $0.04/M input with $0 output. The only supported param is `max_tokens`
  (Summarize caps output at 4000 tokens), with a 1M context.
- Extract does not accept system messages. It needs `response_format` json_schema with
  `strict: false` (per the LiteLLM docs), so it would need plumbing before the app could run it.

### Probe (scratchpad script, direct OpenRouter calls)

Input: `[local path]` (2,112 words, 2,601 tokens).
- Run with no instruction: 338 output tokens, 6.5 s, $0.000104.
- Run with a system prompt asking for "about 150 words": 298 output tokens, 2.8 s, $0.000107.
  The summary came out about 190 words, so the length instruction was not followed.
- The output is plain text. OpenRouter unwraps ScaleDown's `{"summary": ...}`.
- Sending `temperature: 0.7` was silently accepted and ignored, so the app's normal request shape works.
- Both summaries cover the Euler/graph theory point and the "fewer humans understand it" point.
  Neither mentions the OpenAI Navier–Stokes example, the airplane example or the Apollo analogy.

## Transcript cleanup utility

Added `[local path]`
(+ `.md`), committed 30ae5ce in that repo. It produced `transcript-clean.md` / `transcript-clean.txt` next to
the ProfGioScarciotti transcript (3 chapters).

## Pending

- Decide whether to build a transcript-summary challenge (proposed in chat). Nothing has been built yet.

## Transcript-summary challenges (built)

- New paste: `[local path]` (690 KB, 9:38:58). Cleaned to
  `bdnF-UDQPtY.json/.txt` + `transcript-KrimsonRogue-clean.md` (96,554 words) in the same folder.
- `frontend/scripts/build-transcript-summary-prompt.ts` (`pnpm build-transcript-summary-prompt`) wraps a cleaned
  transcript in the shared instructions and writes `challenge-defs/prompts/<slug>.md`.
- Two challenges in `real-life-challenges.json`, category `summarization`, created v1.0 private:
  - `summarize-transcript-ai-and-mathematics`: ProfGio, 13:21, about 250 words, defaultMaxTokens 16000.
  - `summarize-transcript-age-of-scorpius`: KrimsonRogue, 9:38:58, about 800 words, 528 KB prompt, defaultMaxTokens 32000.
- Decision, per a request: no judgeNotes, autoReview off, and scoring by hand plus speed and cost from the run pills.
- Challenges send one user message (there is no per-challenge system prompt), so ScaleDown receives instructions and
  transcript together.
- Direct probe of ScaleDown with each prompt (not recorded as runs):
  - ai-and-mathematics: 2,847 in / 452 out, 2.7 s, $0.00011, 260 words. The summary is generic: no Euler, Mars flag
    or Navier–Stokes, and it attributes a "teleportation device" analogy to AI. The earlier probe, without instructions
    in the message, covered Euler.
  - age-of-scorpius: 119,556 in / 1,323 out, 13.7 s, $0.0048, 780 words, finish=stop.
  - max_tokens 32000 was accepted even though the listed max completion is 4000.
- Lineup asked for: gemini-3.8-flash, haiku-5.5, "luna 6.1". No Luna 6.1 exists on OpenRouter today. The newest
  Luna is `openai/gpt-6-luna` (also `-pro`), and GPT-6.1 exists only as `gpt-6.1-sol` / `-sol-pro`. Asked the user.
- All three have a 1M+ context.
- Pages load on the dev server: challenge page 200 (29 s first compile, 1.9 MB HTML), arena 200 in 5 s.

### Pending
- The user runs both in the Arena: scaledown/summarize, google/gemini-3.8-flash, anthropic/claude-haiku-5.5, plus the Luna pick.

## Third transcript: Asmongold stream

- Paste: `[local path]` (1:52:29, 954 lines).
  Its description has its own chapter list (`0:00 THE CONTROVERSY`), and the views and date are on separate lines.
  The cleanup script was fixed for both (0174d9c+ in that repo). Result: 910 of 910 segments, 2 chapters, full metadata,
  and 339 `[ __ ]` caption masks.
- The builder adds "`[ __ ]` marks a word YouTube's captions filtered out." only when the transcript contains one.
  Age of Scorpius has 136, so it went to v1.1 with a changeNote. It had no runs, and the DB text was confirmed to equal
  HEAD before `--update`. check-prompt-drift had flagged it as "app newer", which was wrong in this case because the
  file was the newer copy.
- `--update` also re-synced the four older real-life challenges. Their metadata was compared against
  `[local path]` and is identical, so nothing was overwritten.
- New challenge `summarize-transcript-hood-warfare-stream` v1.0 private, about 400 words, defaultMaxTokens 16000. Arena page 200.
- ScaleDown probe: 19,656 in / 644 out, 9.3 s, $0.00079, 385 words, no refusal.
- A second ScaleDown run of the ai-and-mathematics prompt gave a different summary (now mentions Navier–Stokes,
  still no Euler), so output varies run to run even though temperature is ignored.

## One-sentence challenge + batch plan

- `[local path]` (JJJacksfilms "Mafia Music for Empty Minds", which
  parodies AI lyrics). Cleaned with the script (13 segments). The prompt is just "Summarize the text below in one
  sentence" with the text as one paragraph: no `[music]` tags, no line breaks, no title, source or "lyrics".
  Confirmed that runs send only `openingPrompt` (runExecution has no system prompt), so `description`/`details`
  can name the song without the models seeing it.
- New challenge `summarize-one-sentence-mafia-song` v1.0 private, defaultMaxTokens 8000.
- Batch plan `frontend/batch-plans/summarize-transcripts-2026-10-13.json`: 4 items × 7 models
  (scaledown/summarize, gemini-3.8-flash, claude-haiku-5.5, deepseek-v4-pro-0813, grok-4.7, gpt-6.1-sol,
  claude-opus-5.5).
  - batchApi true with batchMinPricePerM 8, so only Sol ($10/M out) and Opus ($20/M out) are batched.
    The default $3 gate would also have batched Gemini Flash ($3.75/M).
  - "Latest larger DeepSeek" is V4 Pro 0813. V4.1 exists only as Flash.
  - Grok 4.7 is the newest Grok.
  - Dry run: worst case $2.96 for 28 runs ($1.54 of it batched). maxSpendUsd 5.
- Not yet run. Dev server stopped (port 3058 free) so Johanna can start her own.

## Fifth transcript: Mean Girls in Nursing (conversational tone)

- `[local path]` → QOtMK58oXRI.json/.txt +
  `-clean.md`: 144 of 144 segments, no chapters, 17:54.
- Cleanup script: the watch-page buttons Share/Ask/Save/Download/Clip are dropped, but only where no caption is expected.
  "Ask" had been landing at the end of the description.
- Builder:
  - `--extra "<instruction>"` adds one bullet for a single transcript.
  - The "split into chapters" sentence only appears when the body has `## ` headings.
  - Rebuilding the three existing prompts gives identical files.
- New challenge `summarize-transcript-mean-girls-in-nursing` v1.0 private, about 300 words, plus the extra bullet "very
  conversational tone ... over coffee ... not clinical or neutral". defaultMaxTokens 16000.
- Batch plan extended to 5 items (nursing is item 3): worst case $3.43 for 35 runs, $1.79 of it batched.
  No summarize-* run exists yet, so it runs fresh.

## Gemini 4 Argon coding batch plan (not run)

- Source: `frontend/openrouter-model-lineup-changes/20261013-1216.md` (`google/gemini-4-argon`, $2.00 in / $10.00 out per M,
  1M ctx, catalog max completion 65536, supports `reasoning` / `reasoning_effort`).
- `frontend/batch-plans/gemini-4-argon-2026-10-13-coding.json`: the 8 CODING items from both Muse Wonder plans, model swapped.
  `maxTokens` 128000 → 65536 (the catalog max), `effort: default`, `retries` 0, `maxSpendUsd` 8, no `batchApi`.
- Dry run: 8 runs, 1 model each, no effort warnings, worst case ≤ $5.25 ($0.66 each at the 65536 ceiling).
- Observed output in these rounds: Gemini 3.8 Flash 12k–41k (avg ≈ 22k), Opus 5.5 31k–128k. At $10/M:
  ≈ $0.22/run (≈ $1.80 total) at Flash length; anything Opus-length hits the 65536 cap ($0.66).
- Pending: user runs the plan themselves.

## LiquidAI LFM2.5-24B-A2B: evaluated, no batch plan

- Source: `frontend/openrouter-model-lineup-changes/20261013-1351.md` (`liquid/lfm-2.5-24b-a2b`, released 2026-10-13).
- OpenRouter endpoints: one provider (Liquid, fp8), 128k ctx, max completion 8192, $0.10 in / $1.00 out per M.
  MoE with 24B total / 2.45B active, always reasons, positioned for tool-calling agents.
- No `liquid/*` run exists in dev.db.
- Decision: no coding batch plan. Reasoning and answer share the 8192-token ceiling, and the answers alone in
  these coding rounds run 12k–41k tokens (Gemini 3.8 Flash), so runs would end truncated or empty.
