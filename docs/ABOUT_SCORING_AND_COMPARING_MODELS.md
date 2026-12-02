# Scoring & Comparing Models

This document explains how Johanna Benchmarks scores model runs and how those
scores roll up into the leaderboards and comparisons. It is the conceptual
companion to the code in `frontend/src/lib/scoring.ts`, the `Challenge` / `Run`
/ `Turn` models in `prisma/schema.prisma`, and the benchmark/challenge/compare
pages.

## Guiding principle: holistic human judgment

Scoring here is **human-in-the-loop and holistic**, not mechanical. A run gets a
single score that reflects the scorer's overall verdict on how well the model
did the task. The platform deliberately does **not** compute scores from
formulas, rubrics-as-arithmetic, or automatic penalties. The scorer sees the
full context — every turn, the artifacts, the token cost, how many tries it
took — and renders one judgment.

This is a YouTube-comparison-oriented, opinion-driven benchmark, so trusting the
scorer's judgment (rather than a synthetic metric) is the whole point.

## What gets scored

The unit of scoring is a **Run**: one execution of one challenge against one
model. A run carries:

- `finalScore` — the numeric score (0–100), or `null` if not yet scored.
- `scoreLabel` — for subjective scoring, the categorical label chosen.
- `scoreNotes` — free-text rationale from the scorer (optional).
- `status` — `pending` | `running` | `completed` | `failed`.

Scoring is done from the run detail page via the (admin-only) **Score** form,
which `PATCH`es `/api/runs/[id]`. Only `completed` runs are scored.

### Failed runs are never scored

If a run's `status` is `failed`, it is intentionally left unscored and is
**excluded from every leaderboard and comparison**. `errorMessage` is kept
separate from `scoreNotes` so a transport/harness failure can never be mistaken
for a low-quality model result. A model that crashed the harness should not look
like a model that produced a bad answer.

## Two scoring methods

Each challenge picks one `scoringMethod`:

### Numeric (`numeric`)

A 0–100 slider. The number is stored directly as `finalScore`. `maxScore`
(default 100) documents the intended ceiling.

### Subjective (`subjective`)

A categorical rating that maps to a number via `SUBJECTIVE_SCALE` in
`scoring.ts`:

| Label       | Numeric |
|-------------|---------|
| excellent   | 95      |
| very good   | 85      |
| good        | 70      |
| mediocre    | 50      |
| bad         | 30      |
| very bad    | 10      |

The chosen label is stored in `scoreLabel`; its numeric mapping is stored in
`finalScore` so subjective and numeric runs can still be ranked on one axis.
`numericToSubjective()` does the reverse mapping for display (e.g. coloring a raw
number with a band label).

Color coding (`scoreColor` / `scoreBgColor`) buckets any score into emerald /
blue / amber / orange / red bands for at-a-glance reading.

## Chain modes: single, chat, sampler

How a run is *produced* is governed by the challenge's `chainMode`. This affects
the conversation shape, not the scoring arithmetic — every mode still ends in one
holistic `finalScore`.

### `single`
One-shot. The opening prompt is sent once, no follow-ups. `maxTurns = 1`.

### `chat`
Multi-turn refinement. Follow-up turns (`POST /api/runs/[id]/refine`) resend the
**full conversation history**, so the model builds on prior turns. `maxTurns`
caps the conversation length. Use this when the realistic workflow is iterative —
clarifying, correcting, or expanding on an answer.

### `sampler`
The **same opening prompt** is resubmitted N times (`POST
/api/runs/[id]/resubmit`) with **no shared history** between samples. This probes
run-to-run variance / bias / randomness. `maxTurns` here is a safety cap on the
number of samples. Each sample is a `Turn`; a per-sample verdict can be recorded
in `Turn.rawScore`, but the run's `finalScore` is still the scorer's **holistic
judgment of the whole distribution** of samples.

### Turns

Every model response in a run is a `Turn` (`turnNumber` is 1-based; turn 1 is the
opening prompt, 2+ are follow-ups or additional samples). Turns carry their own
token counts, cost, timing, and provenance. The turn/sample count is surfaced
throughout the UI (the `ChainBadge`, the run detail metadata grid, the challenge
config panel) so it's always visible as context.

## Why there is no automatic retry penalty

Earlier versions of the schema carried a `retryPenaltyPct` field and a
`calculateFinalScore()` helper intended to dock a run's score automatically for
each turn beyond the first (the idea being "first-shot success is more
valuable"). **This was removed.** The reasoning:

1. **It double-counts.** The scorer already sees how many turns a run took and
   can lower the score for "needed hand-holding." Multiplying that judgment down
   again with a fixed percentage penalizes the same fact twice and strips the
   scorer's nuance.

2. **It conflicts with what `chat` mode is for.** Chat mode exists precisely
   because multi-turn refinement is a *legitimate* workflow for some challenges.
   A flat per-turn penalty punishes exactly the mode whose purpose is that extra
   turns are normal.

3. **Not every follow-up is a failure.** A second turn can be a *correction* (the
   model got it wrong) or a *legitimate continuation* (e.g. "now expand option
   3"), or it can stem from an underspecified opening prompt — in which case the
   penalty would be measuring the prompt author, not the model. A blunt counter
   can't tell these apart; a human can.

The signal the penalty tried to capture is real, but it belongs in the scorer's
head, not in an automatic multiplier. So instead of penalizing, the platform
**surfaces the turn count** prominently and trusts the scorer to weigh it.

> If a future challenge type genuinely needs first-shot-vs-refined to be an
> explicit, structured axis, the right design is a per-turn tag the scorer sets
> ("correction" vs "refinement") feeding a deliberate metric — not a blanket
> per-turn deduction.

## Comparing models

Scores roll up at three levels.

### 1. Challenge leaderboard
On a challenge page, completed + scored runs are ranked by `finalScore`
descending. Each row shows the model, the chain badge (turn/sample count), and
the challenge **version** the run was executed against.

### 2. Side-by-side compare view
The compare screen (`/benchmarks/[slug]/compare`) puts runs next to each other.
It is scoped to the current benchmark. Because prompts evolve, it warns when the
selected runs span **multiple challenge versions** ("scores from different
versions may not be directly comparable") or multiple challenges.

### 3. Benchmark model matrix
The benchmark overview builds a model × challenge matrix:
- For each model on each challenge, it keeps that model's **best** scored run.
- It then averages a model's per-challenge bests across the challenges it has
  results for, and ranks models by that average.

So a model is rewarded for its best demonstrated result per challenge, and the
benchmark ranking is the mean of those across the suite.

## Versioning caveat

Challenges are versioned (`majorVersion.minorVersion`) and bumped when the
opening prompt changes, so older results stay interpretable. Each run records the
`ChallengeVersion` it ran against. **Scores from different prompt versions are
not strictly comparable** — the compare view warns about this rather than
silently mixing them. When in doubt, compare within a single version.

## Provider & billing context

A run's `provider` (`openrouter` | `direct` | `external` | `manual`) records how
it was produced. Manual runs (real-world ChatGPT/Claude.ai sessions, etc.) are
scored on the same axis as automated OpenRouter runs, with `billingMode`
(`api` per-token vs `subscription`) and `manualNotes` capturing the real-world
context. The scoring philosophy is identical regardless of provider: one
holistic human judgment per run.
