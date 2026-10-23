# Session log 2026-10-23

## Kimi K3.1 Pro joins the coding rounds and the Kimi K3 rounds

- Source: `frontend/openrouter-model-lineup-changes/20261023-1427.md` (14:27 sync). `moonshotai/kimi-k3.1-pro`: released 2026-10-23, open-weight, post-trained successor to Kimi K3, 1M ctx, max completion 943,718, text+image+video in, $2.00 / $10.00 per M. Supports `reasoning_effort`, not `temperature`/`top_p` in the catalog list. No `:batch` row, so every item runs synchronously.
- Endpoints (`/api/v1/models/moonshotai/kimi-k3.1-pro/endpoints`): two, both Moonshot AI, mxfp4. Standard at $2/$10; `moonshotai/highspeed` (`service_tier: priority`) at $4/$20. The app does not request a service tier.
- dev.db before this session: 0 runs for `kimi-k3.1-pro`. Kimi K3 has 15 runs (13 completed, 2 failed stream-audit-consultant runs on 08-19/08-20).
- K3 rounds by status:
  - Live version, joined in the main plan: last-one-standing, a-hundred-thousand, ship-it-in-1998 (all three are also in the coding set), where-was-this, labubu-pr-nightmare, the three model-fingerprints rounds (temp 1.0, take 1).
  - Versioned up since K3 answered: say-it-in-chinese ×2 (v1.0 → live v1.2), turn-two-cards (v1.0 → v1.1), rosebud-2045 (v1.2 → v1.4). Change notes: say-it and rosebud are editorial rewrites; turn-two-cards v1.1 rewords and adds one requirement. Separate plan, needs `--force`.
  - Left out: the-atomic-bandit (standing exclusion, art pass costs fal.ai credit), stream-audit-consultant (K3 failed both, v1.3 → v1.4).
- "Recent coding challenges": the 16 live single-turn coding rounds from `reflection-beam-1.0-2026-10-16-coding.json` (the 8 open-weights rounds of 10-19/10-21 plus the 8 rounds of 10-16/17), minus atomic-bandit = 15.
- Plans:
  - `frontend/batch-plans/kimi-k3.1-pro-2026-10-23.json`: 20 items (15 coding at 128k, where-was-this 64k, labubu 32k, fingerprints 16k at temp 1.0), effort default, retries 1, maxSpendUsd 22 (first set to 20, under the $20.70 worst case).
  - `frontend/batch-plans/kimi-k3.1-pro-2026-10-23-k3-versioned.json`: 4 items, turn-two-cards at effort medium (what K3 used), maxSpendUsd 6.
- Dry runs: main ≤ $20.70 for 20 runs, versioned ≤ $3.21 for 4 runs (`--force` notes printed per item).
- Expected cost (method in `20260921_ESTIMATING_COSTS_FOR_BATCH_RUNS.md`): field-average output of the 20 main rounds is 496,496 tokens out / 64,180 in, so $5.09 at $2/$10. On the 8 rounds both answered, K3 wrote about 1.5x the field average (ship-it-in-1998 cut off at 48,000), so the verbose figure is ~$7.60. Versioned plan: 99,960 out → $1.02, verbose ~$1.50.
- User picked coding rounds only. Main plan trimmed to the 15 coding items, maxSpendUsd 21; dry run ≤ $19.23. Expected ~$4.75 at the field average (475,389 out / 42,943 in), ~$7 at 1.5x.
- The versioned plan stays on disk, not run. The non-coding K3 rounds (where-was-this, labubu, fingerprints) are not run either.
- Started in background, log in scratchpad `batch-kimi-k3.1.log`.
