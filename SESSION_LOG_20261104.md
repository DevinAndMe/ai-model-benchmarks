# Session log 2026-11-04

## Tencent Hy4 batch plans

Johanna asked whether `tencent/hy4` is brand new or only new on OpenRouter, and for batch plans and runs in
the shape of the 11-03 Crouton Alpha plans if it merits a video.

Inputs:
- Changelog entry: `frontend/openrouter-model-lineup-changes/20261104-0609.md`.
- Crouton plans used as the template: `frontend/batch-plans/crouton-alpha-first-4-2026-11-03.json`,
  `crouton-alpha-rest-2026-11-03.json`, `crouton-alpha-max-effort-2026-11-03.json`,
  `crouton-alpha-max-effort-rest-2026-11-03.json`, `crouton-spark-1.3-fingerprints-2026-11-03.json`.

Findings so far:
- OpenRouter `created` is 2026-11-04 04:20 UTC. Tencent's official release is dated the same day, in Chinese
  press. `tencent/hy4-preview` dates from 2026-08-28.
- Catalog: 1,048,576 context, 65,536 max output, text + image in, $0.417 / $1.2505 per M with a 50% `discount`
  flag on the single Tencent endpoint. Hugging Face has only `Hy4-preview` so far; weights reported as coming soon.

Answer to "brand new or just new on OpenRouter": brand new. IT Home dates the official release 11-04; it adds vision and
computer operation and expands pre-training and post-training over the 08-28 preview. Tencent says weights come soon and
states a large gap to top closed models.

Decisions:
- Johanna: run it, judge results, then decide on the video. Effort pinned to `high` on every item, as Johanna asked.
- No max-effort plans. OpenRouter lists `supported_efforts` high, low, none, default high, so `max` would map to `high`
  and record a mislabeled repeat.
- `maxTokens` 65,536, the catalog ceiling (reasoning + answer). Crouton's 628,000 would clamp to it.
- Same 14 coding rounds as Crouton, the-same-soldier omitted. Fingerprints at temp 1.0, 16k, as in earlier plans.

Plans (`frontend/batch-plans/`): `hy4-first-4-2026-11-04.json`, `hy4-rest-2026-11-04.json`, `hy4-fingerprints-2026-11-04.json`.
Dry run: worst case $0.3286, $0.8227, $0.0603 for take 1. Takes 2-3 need `POST /api/runs/:id/resubmit` on port 3058; the
dev server was not running at 06:13.

Preview data for comparison: completed in cybertruck-rally, last-one-standing (scored good), two-kilobyte-wonder, plus
the-same-soldier and the-email-you-dont-want-to-send outside this set. Output 33,831 to 41,243 tokens on coding, 548 to 674 s.

A stray empty `dev.db` at the repo root, made by a `sqlite3` query run from the wrong directory, was deleted. `frontend/dev.db`
was not touched.

## Hy4 fingerprints (26 models, 3 takes each at temp 1.0, effort high)

Take 1 through the plan, takes 2-3 through `POST /api/runs/:id/resubmit` with `{temperature: 1.0, maxTokens: 16000, count: 2}`;
all three returned 201. The route reuses the run's recorded effort. 9 of 9 takes `stop`, 775 to 4,922 output tokens, about $0.02.
Dev server started for this and stopped afterward.

Nearest by `pnpm check-fingerprints <slug> -- --target hy4`:
- ten-canvas-animation-ideas: Kimi K3.1 Pro 0.26 (mutual nearest), Muse Wonder 0.16, Spark Open 0.15.
- name-ten-story-characters: Particle-1 0.15, DeepSeek V4.1 Flash 1017 0.12, GPT-6 Luna 0.10.
- pick-ten-random-things: Sonnet 5.5 0.19, Pareto 26.10 0.11, Mistral Large 4 0.10.

Reference pairs from the same output: Opus/Sonnet 0.40, 0.24, 0.31; Gemini Argon/Flash 0.20, 0.40, 0.27. The checker says
nothing about lineage.

Pending: 14 coding rounds, chained in the background from 06:15. Logs `hy4-first-4.log`, `hy4-rest.log` in the session scratchpad.
