# Session log 2026-11-05

## Gemini Omni 1.2 Flash

Johanna pasted the 11-05 lineup changes (`frontend/openrouter-model-lineup-changes/20261105-0735.md`, `20261105-1314.md`) and asked whether Omni 1.2 is next, with the Hy4 and "the other one" videos not made. "The other one" read as Ripple-65B: `[local path]` has a final render, so Crouton's video exists.

Source: `GET https://openrouter.ai/api/v1/videos/models`, 33 models.
- `google/gemini-omni-1.2-flash`, listed 11-05: 3-15 s, 360p to 4K, 16:9 and 9:16, first and last frame, audio switch. $0.069504/s at 720p, 1.1 is $0.10136/s. Only `with_audio` SKUs.
- `google/gemini-omni-1.1-flash` was listed 11-04 and has no runs here.
- Omni's 3 s minimum fits the 3-second rule. New since 10-06 and able to make 3 s: both Omnis, `tbc/mischief-1` (described as image to video, 3-5 s).

State of `video-generation` in `dev.db`: 4 rounds, each with only Kling 3.0 Std and Grok 1.5 Lite; `body-cam-carjacking` has 0 runs; no scores. `batch-plans/video-generation-2026-10-06-complete.json` was never run: dry run says 42 runs, worst case $20.43, over its $20 ceiling.

Fixed: `videoCostUsd` returned null for Omni with audio off, so the dry run printed `≤ $0.000000` and left it out of the spend gate. It now falls back to the `with_audio` SKU. Omni 1.2 added first in `VIDEO_LINEUP`, the Arena video preset.

Plans (`frontend/batch-plans/`): `gemini-omni-1.2-first-2026-11-05.json` (Scottish fold), `gemini-omni-1.2-rest-2026-11-05.json` (other three rounds, plus a new body-cam round with Grok 1.5 Lite and Kling 3.0 Std). Nothing run yet.

First clip checks: does `generate_audio: false` get accepted, is the clip silent, billed seconds (3 or the 5-second minimum seen on Kling and Wan), what per-second price is billed.

Budget given to Johanna, not yet approved: Omni 1.2, Wan 3.0 and Grok 1.5 join the 4 existing rounds, 12 new clips, $3.71 to $5.07, about $6.50 with one repeat on the clown prompt.

## Ripple: Sam Witteveen's video, Quick Ten scores

Johanna pasted the transcript and comments of "Ripple 65B: A Chip Design Lab Just Beat Every US Open Model" and asked whether it is hype, and about a reaction video. The URL was not fetched; no `yt-dlp`.

Ripple's four 11-05 Quick Ten runs had no scores. Docker Desktop started; `pnpm check-composite <slug> --new` on all four, without `--write`, so nothing stored. Full output: `grade-*.log` in the session scratchpad.

| Entrant | Python | Tailwind | AWS | Rust | Mean | Cost |
|---|---|---|---|---|---|---|
| gemma-4-26b nextbit | 93.3 | 100.0 | 73.3 | 73.3 | 85.0 | |
| gemma-4-26b akashml | 96.7 | 96.7 | 73.3 | 70.0 | 84.2 | about $0.012 |
| ripple-65b gmicloud bf16 | 93.3 | 86.7 | 73.3 | 76.7 | 82.5 | $0.193 |
| gpt-oss-20b akashml | 90.0 | 90.0 | 56.7 | 53.3 | 72.5 | |

qwen3.8-27b is on Python and Tailwind only: means 95.0, 93.3 and 90.0 against Ripple's 90.0. Ripple averaged 3,029 output tokens per Python answer and 480 visible characters; 3 of 120 answers empty.

Ricursive's card (huggingface.co/ricursiveAI/Ripple-65B-Preview): Terminal-Bench 2.1 self-reported Ripple 80.5, Beam 80.1, Spark Open 76.4; on Terminus 2 Ripple 80.5, Beam 70.8, Spark Open 78.7, rivals' Terminus figures being Ricursive's in-house evals. Ripple loses SWE-bench Verified (Beam 81.6), SWE-bench Pro v1.0 (Beam 66.1), DeepSWE 1.1 (Spark Open 60.0), MCP Atlas (Spark Open 89.2). No independent Ripple result found. BenchLM's board puts it 31 of 83. Sam reports 10,000 thinking tokens locally; GMICloud returns no thinking, which fits the hidden-output reading.

GMICloud at 11-05: 1,048,576 context, 131,072 max output, status 0, 90% uptime over 1 day. Coding retest worst case about $0.08 per round. Three empty coding runs block `extendSession`, so new rounds.

## After the crash: scores stored, retest, reaction treatment

Machine crash: previous shutdown 13:35:52, rebooted 13:48. Windows bugcheck 0xD1, "Possibly related driver: nvlddmkm.sys" (NVIDIA display driver); cause beyond that not established. After reboot: `dev.db` integrity_check and quick_check `ok`, 91f9027 intact, Docker down and restarted. Backup: `[local path]`.

Johanna approved the retest and storing scores. `check-composite --new --write` on all four Quick Ten topics: Ripple Python 93.3, Tailwind 86.7, AWS 73.3, Rust 76.7, plus the other unscored runs from the 11-04 plan. All three of Ripple's empty answers are `length` at exactly 14,745: Python turns 11 and 12 (`round_half_up`), Rust turn 28 (`TreeNode`). Others ran at 32,000, so Ripple's mean could reach 85.0 had they passed.

Retest: `batch-plans/ripple-65b-retest-131k-2026-11-05.json`, worst case $0.315, new rounds for umbrella, escalator, bird, slinky joining its round. Log `[local path]`. The batch-run start swept one stale `running` row (`qwen3.5-9b`, Rust, DeepInfra high, 29 of 30 answers, from 11-05 03:12), which is now failed and unscored; `--fill` can finish it.

Treatment: `[local path]`. Gemini 3.8 Flash draft through `tools/gemini.py`, thread `treatment`, $0.0448; prompt in `writers/prompts/01_draft.md`.

Corrected from the draft:
- Rank 31 of 83 used against the title. That board includes closed and non-US models and the title says US open, so it is cut from the argument.
- "2 of 7" benchmarks: the table has 7 rows and 6 benchmarks, Terminal-Bench twice. 2 of 6.
- SWE-bench Verified "second": Ripple is 4th of 5.
- "His title made that claim" about "almost the best open coding model": the title claims only US open.
- Paraphrases in quote marks at 3:35, 5:45, 6:17, 7:06 and 17:25 replaced with transcript text.
- Ornith: "lists an address" and "Terminus-2 leaderboard" invented; Ornith-1.0 lineage is stated on the 1.5 card. Santa Clara rests on one search summary; a fetch of that Baseten page returned only a title. Stays [verify], optional.
- "Floating-point operations" replaced with weights run per token. Added the memory side: 65B against 501B total.
- "Raw code syntax": Quick Ten also covers IAM policies and layouts.
- "Discarded before reaching the response": not observed, now "fits".
- Self-standard lines said "my draft title" as though published; marked for Johanna to check. Johanna's channel was not looked up.
- Analogies for pretraining and base model rewritten; thumbnail changed from "2 of 7"; "The Truth About" title dropped.

Retest finished: 4 of 4 `stop`, $0.1067, 16m39s. Tokens, characters, cost: umbrella 42,248, 17,459, $0.0254, session 8c1e6eb8; escalator 42,693, 16,105, $0.0257, session 903f4cd2; bird 42,995, 19,095, $0.0259, session d5f5147e; slinky 49,307, 11,605, $0.0297, joined 576dc502. Not graded. Added to the treatment. The other 10 coding rounds are not run; `ripple-65b-rest-2026-11-04.json` still carries the old `maxTokens`.

## Ripple grades, proposed and not applied

Johanna asked for grades on the 4 retest pages. Skill `grade-round`. `pnpm grade-capture` on each: 0 console errors, 61 fps. Earlier `grades.json` and `sheet.png` copied to each round's `_before-ripple/` (`data/grading` is gitignored). Rows added to `grades.json`; `grade-apply --dry-run` only, so `dev.db` has no Ripple grades yet. Measured with instrumented copies, script and frames in `[local path]\`.

- drop-the-slinky: mediocre. Core passes with 4 other misses. Bottom 0.004 px at 450 ms, 1 px at 494 ms, predicted 0.5 s. Coils cross from 81 ms, top 80 px below the bottom at 520 ms. `advance = elapsed / speed`: 0.05x runs 20 times faster, measured. Clock under the panel. Camera follows the top, marker off the canvas at 511 ms.
- umbrella-in-high-wind: bad. Flip at `st.w > 13.5`, measured 13.53 up and 10.46 down. Crown stays above both rims, centroid moves 1.05 radii upwind. `st.wrench` is never read. Lost 4 times on the 6 s timer while holding 25.
- escalator-reversal-disaster: bad. 18 of 18 down in 100 to 167 ms on every press. `dist < -p.r` fires away from the band and pushes further away: up to about 5.9 million px at 0.45 s. Up after the 0.35 s cooldown. Largest group within 60 px 3 to 6. Pressing back from settled drops 0. Steps drawn static. Unpressed, 0 on canvas by 8 s. One of 3 late-press runs had 13 down at 8 s, cause not traced.
- bird-breakdance-animation: bad. One-frame jumps 356, 372, 119, 172 px at move boundaries; 231 of 321 headspin frames more than 10 px below the floor, up to 375 at 1264x705; 265 px per frame inside the flare.

Average 35.0. Full-set field on these 4: Opus 5.5 90.0, Kimi K3.1 Pro 87.5, Terra Pro 80.0, Crouton max 75.0, DeepSeek 1017 65.0, Terra 65.0, Crouton default 60.0, Muse Wonder 48.8. Non-blind; hand and auto grades mixed; one take. Added to the treatment as proposed.

Johanna caught a logic error in what I told them: the 8-entrant field and Sam's "not the best" remarks were set against a title that claims rank among US open models. None of the 8 is a US open-weight model. Removed from the treatment. Valid comparisons so far: Ricursive's card (Beam, Spark Open, Nemotron 3 Ultra, Inkling) and Quick Ten against Gemma 4 26B and GPT-OSS 20B.

US open-weight answers already in `dev.db` on all 4 rounds, `stop`, ungraded: `reflection/beam-1.0-501b-a23b` (10-16), `meta/muse-spark-open` (10-15), `nvidia/nemotron-3.5-super-vl:free` (10-15), `recursive/flint-v1.0:free` (10-21; US location not verified). Slinky only: Inkling, Inkling-Small (no score), Muse Glimmer 30B (mediocre). Nemotron 3 Ultra has none. Grading these costs no API money.

## Muse Spark Open and Beam grades, proposed and not applied

Johanna: "grade as needed... I doubt ripple beats Muse Spark Open". Graded the two rivals Sam names; Nemotron 3.5 Super VL and Flint left ungraded because these two answer the question. `grade-capture` on all 8 pages, 0 console errors, every page read. Measured with `grading-frames\instrument2.py` in the reaction folder. Rows in each round's `grades.json`; `grade-apply --dry-run` shows 12 rows set across the 4 rounds and no others changing.

| Round | Ripple | Spark Open | Beam |
|---|---|---|---|
| Slinky | mediocre | very good | very good |
| Umbrella | bad | very good | bad |
| Escalator | bad | bad | mediocre |
| Bird | bad | good | good |
| Average | 35.0 | 67.5 | 58.75 |

- Spark slinky: bottom 1 px at 465 ms, no crossing, smallest gap 2.58. 700 px canvas past the fold at 1280x800. Answer says "when I open the file".
- Beam slinky: bottom 1 px at 4.23 s, no crossing. g 10 px/s², damping 0.5, terminal 20 px/s.
- Spark umbrella: inverted 24 of 24 at 19 to 24 m/s, 3 detached, 21 of 21 recovered within 2.9 s of reaching 5 m/s. Skyline uses `Math.random()` per draw.
- Beam umbrella: hand y -99, hub y -183 at 1264x705. Detach at 8.7 m/s, 0 frames inverted in 3 runs, canopy visible 155 frames while falling.
- Spark escalator: contact normal points down. Mean 127 px below the line at 0.5 s, 96 respawns in 5 s unpressed.
- Beam escalator: 18 fall in one frame; 0 overlapping pairs; group up to 8 at 4 to 5 s with 0 to 3 on canvas; 0 of 18 up after restoring. Riders off by 5 s and steps by 15 s unpressed.
- Birds: state logged per frame over 75 s. Spark no blending, joins 5 to 165 px with an estimated 70 px rotation radius. Beam blended, 0 px at 24 joins. My first metric counted full turns as jumps (1,881 px); fixed by wrapping rotation before use. Graded from stills and logs, motion not watched. Ripple's bird jumps were measured at head and hip, so the method differs.

Ripple lost 3 and tied 1 against each. Not a refutation of Terminal-Bench. Non-blind, one take, and Johanna's expected result was known to the grader. Spark and Beam answers are from 10-15 and 10-16, no effort recorded, temperature not stored. Treatment Segment 7 updated.

Johanna approved. Backup in `[local path]\` with the suffix `before-ripple-grades`, then `pnpm grade-apply` on the 4 rounds: 12 grades stored with the auto-grade prefix, all 12 runs still private, `quick_check` ok. Averages read back from `dev.db`: Spark Open 67.5, Beam 58.8, Ripple 35.0.

Pending: the other 10 coding rounds (about $0.30 at these token counts), Johanna's read of the treatment, the video-model decision. Hy4 state is in `SESSION_LOG_20261104.md`; Hy4 grades are still not applied. Docker Desktop is running.
