# Session log 2026-11-06

## Ripple vs. U.S. open-weight models: grades and backfill

Johanna asked whether `SESSION_LOG_20261105.md` has enough to compare Ripple with Nemotron, then: "go and grade it and backfill missing runs as we HAVE to have it for my video on Ripple vs. other open-weights U.S. models".

Coverage in `dev.db` at the start (`frontend/dev.db`, read-only query):
- Umbrella, escalator, bird, slinky: Ripple, Spark Open, Beam graded; Nemotron 3.5 Super VL and Flint have `stop` answers, ungraded.
- Cybertruck, neon unicorn, spinning cat, two-kilobyte wonder: Spark Open, Beam, Nemotron, Flint have `stop` answers, ungraded; Ripple has no runs.
- Quick Ten (Python, Tailwind, AWS, Rust): Ripple only among these models.
- Nemotron 3 Ultra: no coding or Quick Ten runs.

Backup: `[local path]`. Earlier `grades.json` and `sheet.png` copied to each round's `_before-nemotron/`.

Plans (`frontend/batch-plans/`):
- `ripple-65b-open-rounds-131k-2026-11-06.json`: Ripple joins cybertruck, 2 KB, neon unicorn, spinning cat at 131,072; worst case $0.3152. A background watcher starts it when GMICloud recovers: status -5 and 0 uptime at 07:06. Log `[local path]`.
- `small-models-us-open-2026-11-06.json`: Spark Open `baseten/fp4`, Beam `nebius/fp4`, Nemotron `crusoe/bf16` (paid twin) on all four Quick Ten topics, same sessions, temperature 0.7, 32,000 limit; worst case $6.40, ceiling $3.50, run with `--yes`. Log `...\logs\quickten-us-open-20261106.log`. Ripple's Quick Ten rows ran at 14,745, which is a known asymmetry.

Not in scope unless Johanna says so: Nemotron 3 Ultra and Inkling (both on Ricursive's card) on these rounds; Flint (U.S. location unverified).

Nemotron 3.5 Super VL measured with `[local path]` and `bird3.py`. Viewport 1264x705, as earlier.
- Slinky: bottom 1 px at 1.092 s, no crossing, smallest gap 5.2 px; 48.7 px/s steady from 2 s to 5 s.
- Umbrella: flip starts at 72 m/s, 71 frames, crown +0.59 to -0.29 radii against rims. Still inverted at 0 m/s. Span 0.68 radii at every wind.
- Escalator: 18 of 18 fall on frame 16 at presses of 0.5, 3 and 11 s. Stand-up needs speed under 60, normal speed is 90: 0 of 18 up in 60 s. 0 on canvas at 30 s.
- Bird: joins up to 24 px; body below the floor line 360 of 360 footwork frames, up to 15 px, and up to 36 px in the drop.

Thunderstorm, power may go out (Johanna). `data/grading` is gitignored, so grade files are copied to `[local path]\` as well as committed notes here.

Nemotron 3.5 Super VL grades PROPOSED in each round's `grades.json`, not applied to `dev.db`: slinky very good 85, umbrella good 70, escalator mediocre 50, bird mediocre 50, average 63.75. Rows script: `[local path]`.
Standing beside them: Spark Open 67.5, Beam 58.75, Ripple 35.0. Non-blind, one take, grader knew the other scores; birds from frames and logs.

Pending: Johanna asked how slinky coil crossing is detected; rechecking it in code through the pages' real loops. Grades on cybertruck, unicorn, cat, 2 KB. Ripple's 4 rounds wait on GMICloud. Quick Ten scoring needs `check-composite --new --write`.

## Coil crossing, checked in code

Johanna asked how crossing is detected and whether it comes from screenshots. It does not. `grading-frames\instrument.py` and `instrument2.py` compute `y[i+1]-y[i]` after each `step()`; a negative value means two neighbors swapped order. All coils share one x, so a screenshot cannot show this, and Nemotron's 6 px dots overlap at gaps under 6 px with no crossing.

Rechecked with `grading-frames\slinky_cross.py`: page's own rAF callback, Release button and slider, fake clock, every neighbor pair on every frame, 6 s at top speed and 30 s at the slowest. Neighbor order holding for every pair means no pair at all crossed.

| Model | Starting gaps, top / bottom | Smallest gap, top speed | Frames with an inverted pair | Bottom moves 1 px |
|---|---|---|---|---|
| Ripple | 11.85 / 3.15 | -7.392 | 254 of 360, first at 100 ms, up to 39 pairs | 500 ms |
| Spark Open | 9.28 / 6.08 | 2.586 | 0 | 467 ms |
| Beam | 6.95 / 4.05 | 2.809 | 0 | 4,233 ms |
| Nemotron | 8.45 / 6.05 | 5.215 | 0 | 1,100 ms |

Ripple's linear springs have no coil contact, so gaps pass through zero. Its first inversion at frame level is 100 ms; yesterday's 81 ms came from 4 kHz steps, between frames. Its slider divides by speed, so at 0.05x the first inversion comes 17 ms after release.

## Quick Ten scored

`check-composite --new --write` on all four; $1.84 spent. Docker up. Scores stored, runs private. Output: `[local path].<slug>`.

| Entrant | Python | Tailwind | Rust | AWS | Mean | Cost |
|---|---|---|---|---|---|---|
| Muse Spark Open, BaseTen fp4 | 100.0 | 100.0 | 96.7 | 100.0 | 99.2 | $1.56 |
| Beam, Nebius fp4 | 96.7 | 100.0 | 83.3 | 86.7 | 91.7 | $0.18 |
| Nemotron 3.5 Super VL, Crusoe bf16 | 100.0 | 93.3 | 86.2 | 80.0 | 89.9 | $0.10 |
| Ripple, GMICloud bf16 (11-05, 14,745 ceiling) | 93.3 | 86.7 | 76.7 | 73.3 | 82.5 | $0.19 |

Nemotron Rust: 29 of 30 answered, one lost to a Crusoe 429. The plan's `--fill` refuses because `fillGaps` sums the whole session's spend ($3.55) against the $3.50 ceiling, and it would also fill two old GPT-OSS rows. Ripple's mean could reach 85.0 had its 3 empties passed (11-05 log).

Nemotron Rust gap filled alone with a throwaway script calling `fillCompositeRun` ($0.0005), so the GPT-OSS rows stayed as they were. Rescored: Rust 86.7, Quick Ten mean 90.0, cost $0.10. Captures done for Spark Open, Beam and Nemotron on cybertruck, unicorn, cat and 2 KB; prior `grades.json`/`sheet.png` copied to `_before-ripple-backfill/`. `spinning-cat-meme` has no earlier `grades.json`. GMICloud still status -5 at 07:21; watcher running.

2 KB proposed, saved in `grades.json` and `T:`: Spark Open excellent, Beam good, Nemotron good. Rows: `grading-framesows-*.json`, writer `write_rows.cjs`.

Cybertruck proposed, saved: Spark Open excellent, Beam excellent, Nemotron very good (2 of 4 rivals wreck on an idle player within 3 s, `truck_idle.py`). Cat: Nemotron very bad, throws `catX` on load. Spark Open and Beam cat wait on a new four-click probe added to `frontend/scripts/gradeProbes.ts`.
Unicorn so far (`unicorn_counters.py`, fake clock): Beam 21 catastrophes in 1,234 served, one per 59, predicted 30 to 60, outside queue 0 or 1. Spark Open 6 in 800, one per 133, predicted 35 to 50, 14.9%. Nemotron at 20x read `Inside shop 10857 / 8`; being retested at lower speed.
GMICloud still -5 at 07:26.

Unicorn: Nemotron proposed bad, measured live with `grading-frames\cdp_checks.mjs`: 18 / 8 at 1x, 224 / 8 at 5x, 10857 / 8 at 20x; counts drop only off screen. Fake-clock run of its page crashed the renderer, so its numbers are real-time. GMICloud still -5 at 07:36.

## All rival grades proposed, none applied

Saved in each round's `frontend/data/grading/<slug>/grades.json` and `[local path]\`. `grade-apply --dry-run` run on all 8 rounds; `dev.db` has no new coding grades yet. Johanna to confirm, then `pnpm grade-apply <slug>` with a fresh backup first.

| Round | Ripple | Spark Open | Beam | Nemotron 3.5 Super VL |
|---|---|---|---|---|
| Slinky | 50 | 85 | 85 | 85 |
| Umbrella | 30 | 85 | 30 | 70 |
| Escalator | 30 | 30 | 50 | 50 |
| Bird | 30 | 70 | 70 | 50 |
| Shared 4 average | 35.0 | 67.5 | 58.75 | 63.75 |
| Cybertruck | waiting | 95 | 95 | 85 |
| Unicorn | waiting | 85 | 85 | 30 |
| Cat | waiting | 85 | 70 | 10 |
| 2 KB | waiting | 95 | 70 | 70 |
| All 8 average | n/a | 78.75 | 69.4 | 56.25 |

Live vs. fake clock on unicorn: Beam 14 in 567 live and 21 in 1,234 fake. Spark Open 1 in 647 live and 6 in 800 fake. Capture's 0 in 219 for Beam did not repeat.
Probe note: page-center clicks in the new cat probe can miss a moving cat; for Ripple's cat use `grading-frames\cdp_checks.mjs cat <folder> <selector>`.

Pending:
- Ripple's 4 coding rounds. Watcher is a shell loop in this session and dies with the machine. If power goes out, run `pnpm batch-run batch-plans/ripple-65b-open-rounds-131k-2026-11-06.json` from `frontend/` once GMICloud's status is 0. Then grade with `grade-capture`.
- Ripple's Quick Ten ran at 14,745, rivals at 32,000. Rerun only if wanted; best case 85.0 stays below the other three.
- Nemotron 3 Ultra and Inkling not run. Hy4 grades and the video-model decision still pending from earlier logs.

## Grades applied; Nemotron 3 Ultra and Inkling priced, not run

Johanna: "yes, please apply". Backup `[local path]`, then `pnpm grade-apply` on all 8 rounds: 16 grades stored, runs private, `quick_check` ok. Read back: Spark Open 78.75, Beam 69.38, Nemotron 3.5 Super VL 56.25 (8 rounds each), Ripple 35.0 (4).

Johanna on the two extra models: $4 total is fine, $8 is not; wanted exact costs first. Plans written, dry-run only:
- `inkling-open-rounds-2026-11-06.json`: 6 rounds, 64,000 limit, worst case $1.56. Slinky and 2 KB answers exist from 08-21, ungraded.
- `nemotron-3-ultra-open-rounds-2026-11-06.json`: 8 rounds on the free slug, $0.
- `small-models-ultra-inkling-2026-11-06.json`: Quick Ten, Ultra free on `nvidia`, Inkling on `together`, $0.60 per run, ceiling $1.70, concurrency 1.

Live prices 08:0x: Inkling only on Together, $1.00 in, $4.05 out, status -2, 72% uptime over 1 day. Ultra free on Nvidia, 65,536 limit, 89% over 1 day. Ultra paid BaseTen $0.60 in, $2.40 out; DeepInfra's 16,384 limit too low for coding.

Estimates from output tokens already recorded: Inkling coding $0.28 (its own 11,161 mean on 5 earlier rounds) to $0.70 (rivals' 28,669 mean). Inkling Quick Ten $0.76 (Beam's 180,414) to $1.49 (Spark Open's 362,038). Ultra free $0; paid fallback $0.87 to $1.41. Expected $1.03 to $2.19; ceiling worst case $3.36. Waiting on Johanna's go.

Johanna: "yes, run both now." Order: Ultra free coding, check first answer, then Inkling coding and Quick Ten. Logs in `[local path]\`: `ultra-coding-20261106.log`, `inkling-coding-20261106.log`, `quickten-ultra-inkling-20261106.log`. If a session dies, re-run the same plan with `--resume` for batch-run, or plainly for composite-run, which skips finished entrants.

Inkling coding finished: see `inkling-coding-20261106.log`. Ultra coding and Quick Ten still running.

Quick Ten scored, stored, private. Backup `dev-*-before-ultra-inkling-scores.db` in `[local path]\`.

| Entrant | Python | Tailwind | Rust | AWS | Mean | Cost |
|---|---|---|---|---|---|---|
| Nemotron 3 Ultra, Nvidia free, quantization unknown | 100.0 | 96.7 | 86.7 | 90.0 | 93.3 | $0 |
| Inkling, Together, quantization unknown | 100.0 | 96.7 | 93.3 | 76.7 | 91.7 | $0.60 |

Inkling coding 6 of 6 `stop`, $0.3349. Inkling total $0.93; estimate was $1.03 to $2.19.

GMICloud back at 08:45; watcher started Ripple plan, log `ripple-open-rounds-20261106.log`. Inkling captured on all 8 rounds, prior grades in `_before-inkling/`.

Ripple plan finished: 4 of 4 `stop`, $0.0821. Cybertruck 46,948 tokens, 2 KB 13,461, unicorn 34,439, cat 41,144. Ultra coding: 6 of 8 done, cat running since 08:43.

Ultra coding finished: 8 of 8 `stop`, $0, 51m10s. All three new sets captured (Inkling 8 pages, Ultra 8, Ripple 4). Grading now. Flags from capture to test: Ultra cybertruck 661 errors (`updateWorldMatrix`), Ultra umbrella Force NaN, Ultra slinky screenshot timeouts, Ripple unicorn `createRadialGradient` non-finite with Served 0, Inkling cybertruck `colors` error with 27,500 at 3 s, Inkling slinky blank.

Live checks (`grading-frames\cdp_run.mjs`, results `grading-frames\rr\`):
- Ripple unicorn: one exception at first customer draw (`createRadialGradient` non-finite), Served 0, Sim time 00:00 at 20 s and 40 s.
- Ripple 2 KB: tentacles use `bx=Math.cos(a)*105*p` with no `cx`, so they sit at the left window edge.
- Ultra slinky: y[0] = 136 at 0.2 s after release, then evals time out (page hung). Ultra umbrella: Force NaN, State Airborne at wind 0 from load. Ultra escalator: Standing 18, Falling 0 through 7.5 s of reversal. Ultra cybertruck: `updateWorldMatrix` every frame, HUD 0 and 120. Ultra cat: `room` before initialization, black. Ultra unicorn at 10x: Served 10, Neon 3, Events 3 at 60 s; Served 31, Events 3 at 180 s; queue 328.
- Inkling slinky: 44 of 45 y values NaN at load. Inkling escalator: 18 DOWN by 1 s, 17 DOWN 45 s after restore. Inkling unicorn at 6x: Served 66, 27.3%, Inside 0 at every sample, 0 events in 180 s.

## Ripple, Inkling, Nemotron 3 Ultra grades proposed, not applied

20 rows in `grades.json` and `[local path]\` (`rows-final3.json`). Non-blind; earlier grades visible to the grader; one take; birds and cats from frames and code.

| Round | Ripple | Spark Open | Beam | Nemotron 3.5 | Inkling | Nemotron 3 Ultra |
|---|---|---|---|---|---|---|
| Slinky | 50 | 85 | 85 | 85 | 10 | 30 |
| Umbrella | 30 | 85 | 30 | 70 | 70 | 10 |
| Escalator | 30 | 30 | 50 | 50 | 50 | 10 |
| Bird | 30 | 70 | 70 | 50 | 70 | 30 |
| Cybertruck | 85 | 95 | 95 | 85 | 50 | 10 |
| Unicorn | 10 | 85 | 85 | 30 | 30 | 30 |
| Cat | 70 | 85 | 70 | 10 | 85 | 10 |
| 2 KB | 70 | 95 | 70 | 70 | 70 | 70 |
| Average | 46.9 | 78.75 | 69.4 | 56.25 | 54.4 | 25.0 |

Quick Ten: Spark Open 99.2, Nemotron 3 Ultra 93.3, Beam 91.7, Inkling 91.7, Nemotron 3.5 90.0, Ripple 82.5.

Spend today: Quick Ten rivals $1.84, Ultra and Inkling $0.93 (Ultra $0), Ripple 4 rounds $0.08, fill $0.0005.
Pending: Johanna to approve applying the 20 grades. Open question: Ultra's 6 failures came from the free slug; paid BaseTen rerun of its 8 rounds is about $0.21 at these token counts, not run.

Johanna: apply yes; paid Ultra rerun yes if under $0.50. Backup `dev-*-before-ripple-inkling-ultra-grades.db`, 20 grades applied.

Paid Ultra rerun: `batch-run` gained a `hostPin` plan field, passed through `executeRun` to the plain `runModel` call. Plan `nemotron-3-ultra-paid-baseten-2026-11-06.json`: baseten/fp4, 24,000 per answer, $0.45 ceiling. Log `ultra-paid-20261106.log`.

Ultra paid (BaseTen) finished: 8 of 8 `stop`, $0.2595, 7m10s. Captured. Rows go to separate runs from the free slug; free grades stay.

Stall 09:3x to 10:08 came from a stray `cat > /tmp/x` in my check command, waiting on stdin; not a page hang.

## Nemotron 3 Ultra on paid BaseTen: grades proposed, not applied

Johanna: "grade the paid Nemotron 3 Ultra pages when it finishes". 8 rows in `grades.json` and `T:` (`rows-ultra-paid.json`). Same answers' prompts, new runs; free-slug grades stay.

| Round | Ultra free | Ultra BaseTen | Ripple |
|---|---|---|---|
| Slinky | 30 | 85 | 50 |
| Umbrella | 10 | 10 | 30 |
| Escalator | 10 | 30 | 30 |
| Bird | 30 | 10 | 30 |
| Cybertruck | 10 | 70 | 85 |
| Unicorn | 30 | 30 | 10 |
| Cat | 10 | 70 | 70 |
| 2 KB | 70 | 70 | 70 |
| Average | 25.0 | 46.9 | 46.9 |

Ripple against Ultra BaseTen: 3 wins, 2 losses, 3 ties. One take on each host, so two takes cannot separate host from run-to-run variation. Quick Ten for Ultra exists only on the free slug. Today's API spend: $3.11.
Pending: Johanna to approve applying these 8.

`HOW_TO_GRADE_RESULTS.md` written at the repo root at Johanna's request; linked from the `grade-round` skill and from memory. Paid Cybertruck clock remeasured alone: 30 fps, 104 after 31.5 s, 15 errors in 35 s. The earlier 113 and 6 came from running four browsers at once. Label unchanged, row corrected.

## Paid grades applied; handoff for the slideshow

Johanna: apply the 8 paid grades, then write a handoff for a new chat that will build an animated slideshow. Backup `[local path]`, 8 applied, `quick_check` ok. Read back: Spark Open 78.75, Beam 69.38, Nemotron 3.5 56.25, Inkling 54.38, Ripple 46.88, Ultra BaseTen 46.88, Ultra free 25.0. All 56 grades private.

Johanna renamed the folder to `[local path]` at 11:17. `cdp_run.mjs` still held the old path and recreated it; file moved back, empty old folder removed, script paths fixed.

`HANDOFF_20261106.md` written at the repo root. Stats export: `tools\export_stats.py` writes `data\us-open-stats.json` in the project folder, 56 coding rows and 44 Quick Ten rows. Deck rules found at `[local path]`.

Links tested with the dev server on 3058: 33 Arena URL forms over 11 sessions returned 200, scoreboard and run pages 200, and `&models=` confirmed in a browser on umbrella. Server stopped afterward; port free; no `nul` file.

New problem, not fixed: `/publish` returns 500 on every load, Prisma `P2029` query parameter limit, `frontend/src/app/publish/page.tsx:15`. Database: 1,643 runs, 4,482 turns. Blocks publishing, not local links.

## Slideshow for the Ripple vs. American models video

Johanna (after /clear): build a slideshow as the basis for the video. Hook mentions Sam Witteveen's video (the handoff's open question, now answered: yes in the hook, not a reaction video). Hype, misleading titles, Ricursive's name and buzzwords as her opinion. Then Ripple vs. U.S. open, U.S. open vs. U.S. closed, then Chinese models of similar size. Refresher slides on each model. Links to localhost, no publishing. "The more stats and the nerdier, the better": quantization, parameters, OpenRouter prices. Must stay readable on mobile: no small fonts, split wide tables across slides, one summary slide with the main numbers.

Format decision: Johanna says the handoff's Remotion advice is outdated. The TemuBenchmark deck source is `[local path]` (not in the `_IDEAS\TemuBenchmark` folder): one HTML file, `.step` builds, Space to advance, N notes, C webcam outline, rem-based so browser zoom works. New deck goes in `[local path]\`.

Snapshots for the deck (no API spend, public GETs): `_IDEAS\Ripple65B-AmericanModelsLineup\data\openrouter-20261106\` (catalog plus per-host endpoints with quantization, price, uptime), `data\hf-20261106.json` (license, tensor count, downloads, likes). Combined by `tools\build_deck_data.py` into `data\deck-data.json`.
Temu render shows the avatar beside the slide, so the slide is about 74% of frame width; no webcam reserve in this deck, and type sized for that. Chart colors validated with the dataviz script: Ripple #DC6612, U.S. open #2F86E6, Chinese #A99220, U.S. closed #C85CC1, all checks pass on #15131B.
Verified on ricursive.com 11-06: page title "Recursive Self-Improvement via AI for Chip Design & Chip Design for AI", and "recursively accelerating the path to artificial superintelligence". Ripple page: $32M, 1.4M rollouts, "about 70x fewer" than Beam. Coverage gaps: closed and Chinese models have no cat round; Qwen3.8 27B has 2 of 8 graded; Gemini, Grok, MiniMax M3.1 Flash, Flint have answers but no grades. DeepSeek's 3 very-bad rounds are cut-offs (64,000 and 128,000 ceilings, one error), so its average needs that note.

Deck wording: Gemini 3.8 Flash thread `writers/threads/deck_01.md`, $0.2306 (above the usual $0.05: 147 slides, 55,111 output tokens). Audited by `slideshow/tools/audit_copy.py` and by reading all of it; corrections live in `slideshow/tools/apply_copy_edits.py`. Fixed: "unquantized" for an unknown-quant free slug, Ripple's umbrella "detached" (grade note: dome goes dark, jumps upwind; my fact sheet introduced the word), "tensors" for parameter counts, an invented reason Gemma had no coding rounds, Beam's unicorn 41 vs. grade note's 40, gendered pronouns for Sam.
Johanna reviewing live: parameter sizes rounded to whole numbers on slides (25B, 4B; decimals made Gemma look huge); decimals on scores gray and smaller, with column padding so points line up.

Decks changes from Johanna's review: both score-spread slides removed (`c-spread`, `res-spread`), the numbers moved to `c-avg` speaker notes. Her passing line, "more expensive models are more consistent", holds with exceptions: Opus 4.5 and Sol Pro 4.9, but Muse Wonder ($20 out) 30.4; Kimi K3.1 Pro (open weights, $10 out) 4.9.
Card positioning sentences: Gemini thread `writers/threads/cards_01.md`, $0.0198. 311 vs. 312 likes: Gemini's 312 matched the snapshot; my "correction" came from an earlier fetch and was reverted.

Deck finished: `[local path]`, 145 slides, README beside it, stills in `slideshow\shots\`. Checks: 0 layout issues at 1640x1090 and 1920x1080 with a 33 px type floor; 30 unique links return 200 on the dev server; Space, Left and number keys driven in headless Chrome; closed-round Arena link confirmed by screenshot, "Showing 7 picked of 28 models". Only that one Arena view was checked by eye. `_IDEAS` is not a git repo, so the deck itself is not committed anywhere. Dev server left running on 3058 for Johanna's review.

Open:
- Sam Witteveen timestamps come from a pasted transcript; check against the video. Re-check for an independent Ripple result before recording.
- Qwen3.8 27B, the closest dense match, has 2 graded rounds. Running 6 more coding rounds and Rust and AWS Quick Ten needs Johanna's approval; rough cost $1 to $1.50.
- Ungraded answers exist for Gemini 4 Argon, Gemini 3.8 Flash, Grok 4.7, MiniMax M3.1 Flash, Flint; grading costs no API credits. Hy4 grades still proposed, not applied.
- Funding figures are press reports, some sources conflict. Nemotron 3.5 Super VL's license (OpenMDW 1.1) is from secondary sources; the official card returned 401.
