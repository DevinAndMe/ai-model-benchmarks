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
- Cost watch: a Monitor polling dev.db (first version ended early: it grepped the log for "stopped", which matched `the-queue-that-stopped` in the plan listing; the replacement reads only dev.db).
- Rounds 1–3, all `stop`, served by Moonshot AI at the standard $2/$10 tier: spinning-cat-meme 46,409 out $0.4657 (0.89x field), escalator 50,112 $0.5021 (1.19x), umbrella 44,112 $0.4420 (1.15x). Total $1.41; 1.06x field so far, projection ~$5.10 for 15.
- Rounds 4–6: cybertruck-rally 56,270 $0.5643 (1.50x), bird 50,498 $0.5057 (1.31x), two-kilobyte-wonder 32,362 $0.3250 (1.15x). Total $2.80; 1.18x field, projection ~$5.65.
- User target: under $6 total; said last-one-standing and page-two-again could have been left out. `--resume` keys ledger items by a stable id (`ResolvedItem.key`), not plan position, so removing items 11/13 between rounds and resuming is safe.
- Round 7: neon-unicorn-frappuccino 55,694 $0.5584 (1.19x). Total $3.36; projection ~$5.65 all 15, ~$5.25 without the two.
- User: omit the two, "but only if you can do it without interruption". The running process holds the plan in memory, so skipping items means killing it between rounds and `--resume`; a kill a few seconds into item 9 leaves an orphan run row that the reaper marks failed inside that round. That is an interruption, so the stop-watcher was cancelled before it fired (7 items done, item 8 in flight, process untouched). The full 15-round plan runs.
- Rounds 8–9: drop-the-slinky 51,783 $0.5195 (1.88x), a-hundred-thousand 19,014 $0.1916 (0.81x; K3 wrote 27,965). Total $4.07; 1.22x field, projection ~$5.80.
- Rounds 10–12: ship-it-in-1998 43,250 $0.4344 (1.26x; `stop`, K3 was cut off at 48,000), last-one-standing 43,245 $0.4343 (1.78x; K3 43,512), the-same-soldier 47,843 $0.4796 (1.21x).
- Rounds 13–15 (page-two-again, the-queue-that-stopped, three-bugs-and-a-lie) failed at 16:33 with OpenRouter 402: the account balance covered 110,382 of the 128,000 max_tokens requested (~$1.10 left at $10/M). Retry also 402. $0 spent on them; 6 failed run rows (2 per round) now sit in those three sessions.
- Batch result: 15 rounds, 12 completed (all `stop`, all Moonshot AI standard tier), 3 failed, $5.42, 113m24s. Ledger `frontend/data/batch-runs/kimi-k3.1-pro-2026-10-23.json` (gitignored). K3.1 averaged 44,973 out per round over the 12, 1.25x the field average; no run near the 128k ceiling (max 56,270).
- Pending: the three failed rounds. `--resume` reruns them (ledger marks them failed, not done). At 1.25x the field they cost ~$0.54 (page-two ~$0.12, queue ~$0.22, three-bugs ~$0.20). Needs either more OpenRouter credit or a lower maxTokens; user decides. Then curate at /publish + `pnpm db:publish-snapshot`.

## Arena restore: "Load 12 older" did not add columns in the browser

- Report: `escalator-reversal-disaster` session `51fe8136…&show=24` showed no Opus 5.5 column. Opus 5.5 did run
  (2026-09-22, completed), 17th of 24 models by latest run, so it is off the default page of 12.
- Server was correct: curl of `show=24` returns 24 results incl. Opus 5.5, `hiddenModels: 0`.
- Cause: the paging links (commits ab57a11, 31f5157) are `next/link` client navigations; ArenaView seeds
  `selected`/`results` from `initialSession` in `useState` initializers, so it kept the old 12 columns. Only the
  banner read the new prop, saw 0 hidden, and vanished. The 10-16 check was curl-only.
- Fix: `key={session:show}` on ArenaView in page.tsx (remount per page). Banner also shows the gray "All N shown ·
  Show only the 12 newest" line when a numeric page holds every column (was hidden at `show=24` of 24).
- tsc + eslint clean; curl `show=24` now renders "All 24 models in this round are shown." Click-through in a
  browser not run by me.
