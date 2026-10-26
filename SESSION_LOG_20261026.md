# Session log 2026-10-26

## Kimi K3.1 Pro video: picking 8 challenges for a head-to-head with Opus 5.5

- Goal (user): record the K3.1 Pro video as a direct pitch against Opus 5.5 on 8 coding challenges; people online call K3.1 close to US flagships, user's own read is "uneven".
- Source: `frontend/challenge-defs/code-probes.json` (28 challenges), dev.db `Run`/`Challenge`.
- Both models completed (no extra spend): two-kilobyte-wonder, cybertruck-rally, drop-the-slinky, umbrella-in-high-wind, spinning-cat-meme, bird-breakdance-animation, escalator-reversal-disaster, neon-unicorn-frappuccino. Exactly 8.
- Opus 5.5 spinning-cat-meme: 3 runs at 64,000 / 120,000 / 128,000 out tokens, which match the requested ceilings; probably cut off. Not checked yet.
- Per-token price is the same on the recorded runs (~$10/M out for both). On the 7 shared visual rounds Opus wrote 1.3x–1.9x more tokens than K3.1, except slinky and two-kilobyte, where K3.1 wrote more.
- K3.1 ran, Opus 5.5 did not: a-hundred-thousand, ship-it-in-1998, last-one-standing, the-same-soldier.
- Never run by any model (9): concentration-game, dont-break-it (multi-turn), no-script-safe, seeded-heraldry, seven-soldiers, surprise-me-game, the-contradictory-spec, the-hundredfold-yen, works-in-firefox.
- Scores: none of the 16 head-to-head runs carry a finalScore. umbrella/escalator/bird have 0 scored runs from any model.
- OpenRouter balance was ~$1.10 after the 10-23 batch (402s); any new runs need credit first.
- Pending: user picks the 8; then score the pairs, run any new rounds, rerun the 3 failed K3.1 rounds if wanted.

## Head-to-head lineup decided, new challenges, review focus, auto-grader

- User: K3.1 Pro vs Opus 5.5 only, so more than 8 rounds is fine; neon-unicorn stays in. Opus 5.5 always with `batchApi: true` (the batch half price explains its recorded ~$10/M out; catalog sync price is $20/M out, K3.1 $10/M).
- User does not want the 3 failed K3.1 rounds (page-two-again, queue, three-bugs) rerun.
- Lineup: umbrella, escalator, bird, slinky, cybertruck, two-kilobyte, neon-unicorn (all already run by both) + the-contradictory-spec (never run) + 3 new challenges below. spinning-cat out (Opus runs at the ceilings).
- New challenges (code-probes.json, prompts/*.md, created v1.0 private): `tablecloth-yank-trick`, `dropped-garden-hose-whip`, `stadium-exit-gate-bottleneck`. Each asks for a numeric prediction before the file and a URL hash preset (`#speed=`, `#psi=`, `#urgency=&gate=&column=`) so a script can drive the page. defaultMaxTokens 128000.
- Wording: drafted by me, edited by Gemini 3.8 Flash (user's request) via a copy of CheaperModelsRoundup's `gemini.py` in the scratchpad `wording/` folder, thread `challenges`, $0.0147. Reverted from Gemini's edit: "follower-force instability" and the pinning outcome in the hose prompt (gave the mechanism away), "agents" → "people" in the stadium prompt, two scoring checks that demanded arches / a readout dropping to zero (a page can legitimately not jam if its prediction says so).
- OpenRouter balance at 2026-10-26: $18.19 (297.30 credits − 279.11 used). Key is the user env var OPENROUTER_API_KEY; frontend/.env has it blank.
- Shakedown: `batch-plans/new-sim-challenges-deepseek-test-2026-10-26.json`, deepseek-v4.1-flash-1017, ≤ $0.23, running in background (log scratchpad `batch-deepseek-test.log`).
- Shakedown done: 3 runs, $0.0836, 9m54s. Sessions: tablecloth ceb8f8ab-ef8a-4711-971b-738c146a98cc, hose 37fcbe70-47a1-4ca4-8704-546ad4927817, stadium 99ffe527-2b5d-4043-a9ae-3aaa2a50c931. All three answers followed the section contract and gave numeric predictions (tablecloth 5.4 / 21.7 ft/s, hose 35 psi, stadium −6 s / −5 s at ~165 s total).
- Opus 5.5 spinning-cat-meme: all 3 runs `finish_reason=length` with an empty response (64k/120k/128k). No usable Opus answer exists; out of the lineup.

### Round Review focus (commit e7bc7ef)
- `src/lib/reviewFocus.ts`, POST /api/reviews `focusModels`, history route returns `focus` {candidates, suggested, pinned}, panel picker "Judge only selected models" + "Strongest 6".
- Check against umbrella (8d40774d) and escalator (51fe8136): suggestion = kimi-k3.1-pro (pinned, newest in round), muse-wonder, opus-5.5, gemini-4-argon, gpt-6.1-sol-pro, sonnet-5.5. Umbrella has 25 candidate answers.

### Auto-grader
- `scripts/grade-capture.ts` + `scripts/gradeProbes.ts` (per-challenge probes), `scripts/grade-apply.ts`, skill `.claude/skills/grade-round/SKILL.md`. Output in gitignored `frontend/data/grading/<slug>/`.
- Harness bugs found and fixed: second tab throttles rAF in the test tab to 3 fps (single tab during capture, pixel math afterwards in a helper tab: 61 fps); SwiftShader gives 11 fps (GPU/d3d11 now default, GRADE_SOFTWARE_GL=1 for fallback); file:// pages read as Windows-1252 (BOM on page.html).
- grade-apply derives score from label via lib/scoring.ts SUBJECTIVE_SCALE (95/85/70/50/30/10), the hand-grade scale; prefix `[Auto-graded by Claude Code from screenshots]`; never overwrites a hand grade without --overwrite.
- Umbrella capture, Opus vs K3.1: both 61 fps, 0 console errors. Motion at max wind Opus 7.52, K3.1 1.49; back-down Opus 1.93, K3.1 0.10.
- DeepSeek shakedown capture (evidence in data/grading): hose still at 0–30 psi, burst at 35 that settles, sustained ≥ 40 (its prediction: 35). Tablecloth 0/6 on table at 2.3–6.4 ft/s, 6/6 (3 upright) at 25 and 60 (its prediction: 5.4 / 21.7). Stadium emptied 35.9 s calm vs 15.2 s rush (predicted −6 s of ~165 s); column at rush 15.2 → 17.9 s (predicted −5 s, wrong direction).
- tablecloth-yank-trick → v1.1 (count once everything stopped; the DeepSeek page froze at 5 s). Updated via a one-entry temp defs file so `--update` touched no other challenge's unversioned details. Drift check clean before and after.
- Probes: `untilStable` step (poll on-screen text until it stops changing) for tablecloth and stadium; sheets wrap at 5 per row.
- Head-to-head plan `batch-plans/kimi-k3.1-pro-vs-opus-5.5-2026-10-26.json`: contradictory-spec (new round), tablecloth v1.1 (new round + DeepSeek), hose + stadium (extend shakedown sessions). batchApi true → Opus on batch, K3.1/DeepSeek sync. Dry run ≤ $9.05.

### Grades for the 7 existing head-to-head rounds (drafted, not applied)
- Captured with grade-capture; umbrella probe now ramps the wind (35/50/65/80/100%) instead of jumping to max, which had ripped K3.1's umbrella away before it could invert.
- Escalator "clicked RESTORE" log was a toggle relabeling itself on click; the probe pressed REVERSE correctly. Log now records the label before clicking.
- Draft grades in data/grading/<slug>/grades.json (dry-run OK, nothing written to Run yet):
  umbrella Opus excellent / K3.1 very good; escalator 85/85; bird 85/85; slinky 95/95; cybertruck 95/95; two-kilobyte 95/95; neon Opus 95 / K3.1 85. Opus mean 92.1, K3.1 89.3.
- Convergence found: both models titled the bird "Pigeon Breaks" (city pigeon, iridescent neck, misregistered print), both named the cybertruck arena "Voltage Bowl". Opus's 2 KB subject is moon jellies (the subject the lighthouse ban relocated to); K3.1's is a koi pond.
- Head-to-head batch running: contradictory-spec session 5ea9ccee-d6bf-4fba-9d1b-d63afc19a430, Opus batch batch-1793019209-xdtKOMCm6q0wRXa1VDZn.
- Pending: apply grades after user OK; grade the 4 new rounds once Opus's batch answers land (`pnpm batch-poll`).

### Grades applied, cost comparison, official benchmarks
- `pnpm grade-apply` on the 7 rounds: 14 runs written (auto-graded prefix). Opus 92.1 mean, K3.1 89.3.
- Cost, 7 shared rounds: Opus 504,451 out tokens vs K3.1 340,831 (Opus 1.48x). Opus wrote more on 5 of 7; K3.1 more on slinky (1.64x) and two-kilobyte (2.52x). Opus batch $5.06 (all runs batchId set, $10/M out), Opus at list sync price $10.11 ($4/$20), K3.1 $3.42 ($2/$10). K3.1 took 6.0–11.7 min per answer, 72–90 tok/s.
- Official/independent numbers (secondary sources reproducing Moonshot's table + Artificial Analysis/Vals/LiveBench/Arena): AA Index Opus 5.5 max 58 ($5.98/task) vs K3.1 Pro 55 ($2.11/task); Moonshot table wins SWE-Marathon 51.7 vs 46.3, DeepSWE 75.5 vs 74.2, loses ProgramBench 31.5 vs 65.0, HLE-Diamond 39.4 vs 60.9, TB-Science 38.1 vs 63.3; Arena WebDev 1,692 vs 1,807; Vals Index 62.5 vs 70.2; LiveBench 71.3 vs 85.1 (agentic 39.1); Terminal-Bench 4.0 AA 67.2 vs 59.6 but Vals 63.6 vs 65.2. Moonshot ran its agentic evals in Claude Code. Sources: kingy.ai/blog/kimi-k3-1-pro, yottalabs, AA comparison pages.

### Fingerprints: Kimi K3.1 Pro joins the three 10-18 rounds
- Plan `batch-plans/kimi-k3.1-pro-fingerprints-2026-10-26.json` (extendSession, temp 1.0, 16k) = take 1, $0.0215. Takes 2-3 via POST /api/runs/:id/resubmit {temperature 1.0, count 2}; dev server listens on **3058**, not 3000. Total $0.065, 3 takes on each round.
- `pnpm check-fingerprints <slug> --target moonshotai/kimi-k3.1-pro`, 18 models:
  - random picks: K3.1 nearest GPT-6 Luna 0.47 (mutual nearest; shares Maya, 1642, Lisbon, otter), Grok 4.7 0.39, DeepSeek V4.1 Flash 0.23; Kimi K3 0.16; Opus 5.5 0.07 (14th of 17).
  - names: GPT-6 Luna 0.26, Pareto 26.10 0.22, Kimi K3 0.19; Opus 0.14 (5th). K3.1 is Opus's nearest model outside the Claude family on names (0.14).
  - animation ideas: Gemini 4 Argon 0.18, Gemini 3.8 Flash 0.13, Kimi K3 0.13; Opus 0.07.
  - K3's nearest (same rounds): random MiMo/GLM, names K3.1/Luna 0.09, animations Argon/GLM. K3 → Luna is low; K3.1 → Luna is high. The K3 → K3.1 post-training shift points at GPT-6 Luna, not Claude.
  - Reasoning tokens on random picks: K3 ~1,600/take, K3.1 ~400/take (25 s → 18 s).
- "Voltage Bowl": only Opus 5.5 and K3.1 of 38 cybertruck entrants. "Pigeon Breaks": 4 of 23; pigeon: 13 of 23.

## Head-to-head batch finished (K3.1 side), 11:28

- K3.1 Pro answered all four: contradictory-spec 60,060 tok $0.60 30 min; tablecloth 54,598 tok $0.55 32 min; hose 34 min $0.57 (first attempt dropped mid-stream, retry ok); stadium 47,517 tok $0.48 27 min. K3.1 ran ~30 tok/s today vs 72-90 on 10-23.
- `pnpm batch-poll` 11:27: Opus contradictory-spec came back `finish_reason=content_filter`, content null, refusal text "This request triggered restrictions on violative cyber content and was blocked under Anthropic's Usage Policy" (413 output tokens, $0.0057). Prompt is a cinema ticket page; likely triggers: sandboxed frame / no network / JS-off wording. Run cmvp9cd2y0000owunvl6ytvyq kept as evidence.
- Re-queued one Opus column on the batch API: `batch-plans/opus-5.5-contradictory-spec-retry-2026-10-26.json` (extend 5ea9ccee…, empty answers are fair game for an extend). If it refuses again, that is a result for the video, not a bug.
- Opus tablecloth / hose / stadium still in_progress on the batch endpoint.
- grade-capture started for K3.1 (+ DeepSeek on the three sims) on all four rounds.

## Grading the four new rounds (K3.1 + DeepSeek), 12:00-13:00

- grade-capture probe changes: new `pick: n` step (clicks the first n free seats; checkbox labels, so it works with JS off); contradictory-spec probe now picks 3 then 12 seats with JS on and off (BLOCK_BOOKING). `untilStable` takes an optional `match`, so a status stuck on "Pulling..." no longer counts as a settled result (tablecloth uses it). Regex written as `/.../.source` after a "\W" in a plain string literal lost its backslash.
- Measured: tablecloth K3.1 3.5/4/4.5 ft/s → 0/0/1 on table, 22 → 6, 23+ → 7 (predicted 4.5 and 23.0). DeepSeek tablecloth never posts a count ("Pulling..." forever; resting contact never drops below its 0.05 stop threshold).
- Hose K3.1 whips at 15 and 20.9 psi (predicted onset 25.9); hose leaves the frame at 60-90 psi. DeepSeek hose: still 30, burst 35, sustained 40 (predicted 35).
- Stadium K3.1: calm 1:08, rush 0:33, rush+column 0:35, calm+column 1:11 (predicted rush slower by 26 s and column −18 s; both signs wrong). DeepSeek: 35.4 / 14.9 / 18.1 / 40.5 s; visible overlaps; meter 887-939 p/min vs claimed 80-95.
- Draft grades in data/grading/<slug>/grades.json, not applied yet (shown to the user first).

## GPT-6.1 Terra added (released 2026-10-26, $1/$5, :batch $0.50/$2.50), 14:32

- Opus 5.5's four batch columns still in_progress after ~5.5 h. The user wants Terra in the video and a cap of ~$7 total.
- `batch-plans/gpt-6.1-terra-head-to-head-sync-2026-10-26.json` (batchApi false, worst $4.48): Terra extends the seven graded rounds (umbrella 8d40774d, escalator 51fe8136, bird 483e2d94, slinky 576dc502, cybertruck b4d77d6c, two-kilobyte 3cffe64d v2.0, neon a50eb01a), 128k each. Running in background, log scratchpad `batch-terra-sync.log`.
- `batch-plans/gpt-6.1-terra-new-rounds-batch-2026-10-26.json` (batchApi true, worst $1.12): Terra extends contradictory-spec 5ea9ccee (64k), tablecloth b7e552d6, hose 37fcbe70, stadium 99ffe527. Submitted, 4 queued (batch-1793039557… to …562).
- Grades for K3.1 + DeepSeek on the four new rounds are drafted, not applied (asked the user whether to apply now or with Opus).

## Terra sync results + draft grades, ~15:00

- Sync plan finished: 7/7, $0.2867, 10m32s. Output tokens: umbrella 6,228 · escalator 8,023 · bird 10,164 · slinky 5,177 · cybertruck 9,178 · 2KB 7,155 · neon 10,665 = 56,590 total (Opus 504,451, K3.1 340,831 on the same rounds).
- grade-capture done for Terra on all seven. Draft labels (in grades.json, not applied): umbrella good, escalator good, bird good, slinky mediocre (top falls through the bottom at ~220 ms, no mass-mass contact), cybertruck excellent, 2KB very good (1,815 vs 1,818 reported), neon excellent (774 drinks / 7 events = 110 vs predicted 108). Mean 76.4 vs Opus 92.1, K3.1 89.3.

## Grades applied (user: "Yes, apply the grades"), ~15:45

- grade-apply on all 11 rounds: Opus/K3.1 unchanged on the seven; Terra 70/70/70/50/95/85/95; K3.1 new rounds 85/95/50/70; DeepSeek tablecloth 30, hose 70, stadium 30.
- Terra batch columns came back ($0.0288 + $0.021 + $0.0222 + $0.021, 8-11k tokens each). Captured and graded: contradictory-spec good (70; no euro figure, JS-off total stays $0.00 with a manual-multiply note), tablecloth mediocre (50; count never posts, both boundaries miss), hose very good (85; 11 psi predicted, still at 6, whipping at 16, μ=0.005), stadium bad (30; permanent jam, 205-219 of 220 still inside after 5:12, 0.0 exits/min). All applied.
- Opus 5.5: 4 batch columns still in_progress (~7 h).

## Dev server hosed by a second `next dev`, ~16:00

- The user ran `npm run dev` while `next dev -p 3058` (pid 16700, since 09:51) was up. The second instance exited after 7.8 s (port/lock) but rewrote `.next/dev/build-manifest.json`, `fallback-build-manifest.json` and `.next/dev/server` first; the running server then returned 500 with "An unexpected Turbopack error occurred".
- No runs were in flight in the server (DB: 4 queued = Opus batch columns at OpenRouter). Killed the server tree (cmd 19040) and a stale grade-capture from 08:23 (pid 3576 + its headless Chrome). Port 3058 free; the user restarts with `npm run dev`.

## Round Review: run-now override + past reviews list, ~16:30

- No round reviews exist yet on the 11 head-to-head rounds (newest on any of them: cybertruck 2026-09-10, Opus 5 judge, 17 models). An Opus 5.5 judge on a 3-model coding round projects over SYNC_COST_CEILING_USD ($0.10), so it would batch, and Opus batches have been sitting 7+ h today.
- `decideReviewTransport` takes `requested: "sync" | "batch" | null`; POST /api/reviews accepts `transport`. Media still forces sync. Panel checkbox "Run now at full price (skip the batch endpoint)", remembered in localStorage `arena-review-run-now`.
- GET /api/reviews?arenaSessionId=…&all=1 lists every review for a round (newest first: date, status, judge, effort, cost, historyCount, hookLine, models judged). Panel shows it as "Past reviews (n)" with an "Open deck" link to /review/<id>.
