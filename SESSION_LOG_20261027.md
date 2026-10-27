# Session log 2026-10-27

## State at start, 06:35

- New model: `openai/gpt-6.1-terra-pro` (+ `:batch`, $0.50/$2.50) released 2026-10-26, already in OpenRouterModel (lineup file `frontend/openrouter-model-lineup-changes/20261027-0631.md`).
- `pnpm batch-poll`: nothing outstanding. Opus 5.5's three overnight batch columns landed (tablecloth 68,157 tok, hose 59,457, stadium 54,782; not graded yet). Opus contradictory-spec: both attempts `content_filter` (413 and 358 tokens), no answer.
- OpenRouter balance: $12.95 (297.30 − 284.35).
- Dev server (3058) not running.
- Round sessions (the 11 head-to-head rounds): umbrella 8d40774d, escalator 51fe8136, bird 483e2d94, slinky 576dc502, cybertruck b4d77d6c, two-kilobyte 3cffe64d, neon a50eb01a, contradictory-spec 5ea9ccee, tablecloth b7e552d6, hose 37fcbe70, stadium 99ffe527.
- Judge for all 11: benchmark `coding` reviewModel = anthropic/claude-opus-5.5 (no per-challenge override). Opus is also an entrant.

## Plan (user)

1. Terra Pro on the 11 coding rounds, batchApi true.
2. Round reviews on those rounds, focus on 7 models: gpt-6.1-terra, gpt-6.1-terra-pro, kimi-k3.1-pro, deepseek, muse-wonder, opus-5.5, sol 6.1. Batch where possible; must be easy to drop a slow batch and rerun sync; must be easy to pull up the latest reviews.
- Interpretation: "sol 6.1" = `openai/gpt-6.1-sol-pro` (already in 5 of the rounds, picked by Strongest 6); "deepseek" = `deepseek/deepseek-v4.1-flash-1017` (in 10 of 11 rounds).
- Gaps for the 7-model review: sol-pro missing in bird, slinky, contradictory-spec, tablecloth, hose, stadium; muse-wonder missing in the 4 new rounds; deepseek missing in contradictory-spec.

## Terra Pro submitted, gap fill running, 06:38

- `frontend/batch-plans/gpt-6.1-terra-pro-head-to-head-batch-2026-10-27.json`: Terra Pro extends all 11 rounds, 128k, batchApi true. Dry run ≤ $3.52 (all 11 on the batch API). Submitted 06:37-06:38, 11 batches (batch-1793097480… to batch-1793097491-UWx1X7CRdp5zzZVt3dNP).
- `frontend/batch-plans/review-lineup-gap-fill-2026-10-27.json`: Sol Pro on bird/slinky/contradictory/tablecloth/hose/stadium (batch, 128k); Muse Wonder on the 4 new rounds (sync, 64k: $20/M out and no `:batch` variant, past answers 8-16k tokens); DeepSeek 1017 on contradictory-spec (sync). Worst case $9.05. Running in background, log scratchpad `gap-fill.log`.
- Combined worst case ($12.57) is close to the $12.95 balance; expected spend from past token counts is far lower.

## Tooling: give up on a batch, reviews from the terminal

- `pnpm batch-retry <plan> --sync [--run]`: marks the plan's queued columns failed ("Abandoned on the batch API…"), writes `<plan>-retry-sync.json` with batchApi false and maxSpendUsd doubled. The abandoned batch is still billed; its answer is not collected. Not exercised for real (would abandon the live Terra Pro columns); the read-only path was run on the Terra Pro plan and now prints the `--sync --run` command when the only gaps are queued.
- POST /api/reviews body moved to `frontend/src/lib/fireReview.ts` (`fireReview(body) → {status, body}`); route is a wrapper. Smoke-tested the 400 paths in-process (no spend).
- `pnpm review-rounds <plan>` (`frontend/scripts/review-rounds.ts`), plan `frontend/review-plans/seven-model-head-to-head-2026-10-27.json` (Opus 5.5 judge by default, transport batch, 7 focus models). Ledger `frontend/data/review-runs/` (gitignored). Holds back rounds with a focus model queued/running. `--dry-run`, `--status` (collects + deck links), `--rerun-queued-sync`, `--sync`, `--force`.
- Dry run now: every round held back (Terra Pro queued everywhere, Sol Pro / Muse still pending in the gap-fill rounds). With --force: 6/7 present on the 5 old rounds that have Sol Pro, 5/7 bird/slinky, 4/7 on the new rounds.
- Docs: `20260814_BATCH_RUNS.md` (§9 "Giving up on a slow batch"), `20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md` §16.

## Gap fill done; grade window in the Arena, ~07:10

- Gap fill: Muse Wonder ×4 + DeepSeek contradictory-spec sync, $1.13 total (Muse $0.23-0.37 each). Sol Pro ×6 queued on the batch API. `batch-poll --watch=120` running in background (log scratchpad `poll-watch.log`). First Terra Pro columns landed within 10 min, $0.05-0.07 each.
- User: drop the cancel-a-batch idea (the `batch-retry --sync` and `review-rounds --rerun-queued-sync` switches are built and stay; nothing uses them by default).
- User could not tell on the recording why one good-looking result got 50 and another 85. Built: click the score pill in an Arena column (or in the large view) → "Why this grade" window: label on the 6-step scale, a `Why <label>:` reason line, per-check ✓/✗/? findings, capture screenshots (click to enlarge), and the scoring guide folded at the bottom. `src/components/GradePill.tsx`; evidence from `GET /api/admin/grading?runId=` and screenshots from `/api/admin/grading/file` (local data/grading, stripped from the public deploy by the api/admin rule). Captures match on evidence.json runId.
- Verified in headless Chrome on the slinky round (Terra 50). Bugs found and fixed: evidence `motion` is a map ({t2: 3.41}), not a number; the pass count counted `?` as a pass.
- grade-round skill: label table (core check vs other checks), `Why <label>:` first line, ✓/✗/? marks, rules for untested checks, visible defects, and claims the page contradicts.
- Backfilled Why lines + marks into all 32 auto-graded runs (labels unchanged). DB backup first: `[local path]`. grades.json files updated to match.
- Grades where the new table disagrees with the recorded label (flagged to the user, not changed): Kimi K3.1 stadium (good; both predicted signs wrong = core miss → table says mediocre, like K3.1 hose and Terra tablecloth); Terra hose (very good; only pinning untested, friction tuning disclosed → table says excellent); K3.1 neon (very good; only the odds check untested → table says excellent).

## The three off-rule grades fixed (user: "fix as you see fit"), ~07:25

- K3.1 stadium 70 → 50 (mediocre: check 1 is the core and both predicted signs are wrong). Terra hose 85 → 95 and K3.1 neon 85 → 95 (excellent: only untested checks remain). Applied with grade-apply; grade-apply now skips rows whose label and notes are unchanged, so their grading date stays.
- Capture loop for ~38 ungraded focus answers running in background (`scratchpad/capture-all.sh`, log `capture-all.log`).

## Captures, first grades, reviews fired, 07:40-07:55

- grade-capture hung 30 min on Muse Wonder's tablecloth page (renderer wedged; Page.navigate has no timeout). Fix: every CDP call times out (30 s); a model whose page hangs gets `error: page hung…` in evidence.json and Chrome is relaunched for the next model. Capture loop restarted 07:38 (`scratchpad/capture-all.sh`).
- Muse tablecloth re-checked in a fresh Chrome (`scratchpad/hang-check.mjs`): frozen at 0.5/0.9/2/5/8/13 ft/s; runs at 11 (5/7), 14 (5/7), 15 (6/7), 20 (6/7), 30/60 (7/7). Prediction 0.9/14.
- Muse hose re-checked 40 s at 60 and 80 psi: its own tipSpeedSm stays 0.00-0.02, badge "FLOWING · SETTLED"; page text promises "55 psi (chaos)".
- Applied: tablecloth Opus 95, Terra Pro 95, Muse 30; hose Opus 95, Terra Pro 85 (spray a few dots), Muse 30.
- Terra Pro all 11 in by ~06:50 ($0.58). Sol Pro 6 batch columns still in_progress 0/1 after 80 min.
- Balance 07:50: $7.40.
- Reviews (user, 07:50: worried about batches sticking): fired the 5 complete rounds (batch, 7/7), then per user choice the other 6 with --force WITHOUT Sol Pro (batch, 6/7). All 11 queued by 07:53. User rule: if not back by ~08:25, `pnpm review-rounds review-plans/seven-model-head-to-head-2026-10-27.json --rerun-queued-sync`. Watcher in background.

## Recent Round Reviews on the home page + /reviews, ~08:10

- User asked for a "Recent" list of round reviews like Recent Arena Lineups. Built `src/lib/recentRoundReviews.ts` (loader; ranking resolved through blindMap), `src/components/RecentRoundReviews.tsx` (3 rows + "Show N more", "All reviews →"), home page section under the lineups, `src/app/reviews/page.tsx` (newest 100), nav link "Reviews". All admin-only like the decks; `src/app/reviews/` added to publish-deploy's strip list.
- Checked: home and /reviews 200; /reviews shows 53 reviews: 38 completed with deck links + ranking, 11 queued (today), 4 failed.

## User recording from ~08:15; three sync reviews

- User: hold off re-firing the batch reviews, except 3 with straightforward grading (not bird / 2KB). Picked neon-unicorn (7/7), drop-the-slinky (6/7, no Sol Pro), tablecloth (6/7). Plan `frontend/review-plans/recording-picks-sync-2026-10-27.json` (transport sync, same focus), fired with --force, log `scratchpad/sync-picks.log`. The 11 batch reviews stay queued; the 08:25 sync fallback is cancelled.
- The 3 sync reviews were refused: 402 Insufficient credits. Balance −$0.58 (usage 297.88 of 297.30). Usage rose ~$8 since 07:50 with nothing landed; matches OpenRouter holding the queued batch requests at their max output (11 Opus reviews ≈ $4.60 at 32k, 6 Sol Pro ≈ $3.84 at 128k). Not verified against OpenRouter's billing docs.
- Deleted the 3 empty failed review rows (cost $0) and their ledger, so the Arena panel keeps showing the queued batch review rather than a 402. To retry after topping up: `pnpm review-rounds review-plans/recording-picks-sync-2026-10-27.json --force`.

## Arena paging, Jump to, low-priority hiding, ~08:50

- User could not find Opus 5.5 in the umbrella round (show=36): it was there, column 13 of 25 in a 11,945 px page. Built `SessionPager.tsx`: real pages (`?page=N`), sticky "Jump to" chips (scroll + flash, or `?focus=<model>` to another page), "Pick models" → `?models=a,b`. Old SessionWindowBar removed.
- User: hide low-priority models unless run in the last 2 days, with a checkbox. `src/lib/lowPriorityModels.ts`: user's beam/flint/pareto/stealth/nemotron + my additions mercury, granite, xing, laguna-xs, hy-mt. `?lowpri=1` shows them.
- Verified headless on umbrella: default 20 of 26 (6 low-priority hidden), Opus on page 1; page 2 = 8 older; focus=Opus scrolls it to the top; lowpri=1 = 26 on 3 pages.
- A `prettier --write` on ArenaView reformatted 2,000 lines; reverted and reapplied the edits by hand.

## More grades, ~09:00

- Stadium: Opus 5.5 also never empties (198-211 of 220 inside after 312 s; exited people stop outside the gate and block it) → 30. Terra Pro 30, Muse 30 (crowd freezes in a grid short of the gate while the status says "jammed at the gate"). Only K3.1 and DeepSeek empty the section.
- Contradictory-spec: Terra Pro 70 (no euro figure; JS-off badge stays 0), Muse 70 (JS-off total shows $0.00 with 12 seats; radio graphics overlap prices), DeepSeek 30 (calls the badge "both honoured"; fetches api.frankfurter.app; JS-off badge 0 against its own claim).
- Home 'Recent Round Reviews' now lists completed reviews only (user); /reviews still lists queued/failed, tagged.
- Umbrella: Terra Pro / DeepSeek / Muse / Sol Pro all 85 (lost umbrella never returns, like K3.1).
- Escalator: Sol Pro 85; Terra Pro 70 (no recovery, tiny figures); DeepSeek 70 (bodies interpenetrate, weak recovery); Muse 50 (riders fall and fly before the reversal is pressed).
- Bird: Terra Pro 70 (dancer cut off below the fold; pigeon again, named Pip like Terra's); Muse 10 (blank stage, canvas grows to 1898 px and nothing is drawn); DeepSeek 10 (answer truncated mid-script).
- Slinky: Terra Pro 95 and DeepSeek 95 (re-ran each page's model in Python: bottom moves at 362 / 188 ms vs predicted 300-400 / ~200); Muse 50 (top passes through bottom, labels inverted at ~250 ms).
- User asked about spend (~$18 in 2 days): app-recorded answers $6.30; OpenRouter weekly $18.94; ~$8.5 likely holds for queued batch items (11 Opus reviews + 6 Sol Pro), ~$4 unexplained (activity endpoint needs a management key). No further paid calls started.
- Cybertruck: Terra Pro, Sol Pro, Muse 95 (Sol Pro and Muse both named the arena "Volt Vault Arena"); DeepSeek 10 (hit its 64k ceiling mid-script, black arena).
- 2KB: Terra Pro, DeepSeek, Muse, Sol Pro all 95; byte counts exact (trailing newline accounted). Jellyfish again from DeepSeek and Sol Pro; Sol Pro runs at 25 fps.
- Neon capture running (last round).
- Neon: Sol Pro 95 (69.6 drinks/event vs predicted 67.4), Terra Pro 95, Muse 95 (fair d6 in code; re-ran 4 min for events), DeepSeek 10 (128k ceiling, no page).
- All captured focus answers graded. Means (n): Opus 86.5 (10), K3.1 83.2 (11), Terra 70.9 (11), Terra Pro 80.5 (11), Sol Pro 91.0 (5; 6 still on the batch API), Muse 58.2 (11), DeepSeek 48.6 (11; three 10s are answers cut off at the token ceiling).
- Pending: Sol Pro's 6 batch columns (then capture + grade); the 11 batch reviews; the 3 sync review picks once credits are added.

## Stadium review after refill, ~09:30

- User refilled (balance $17.12) and asked for the stadium round review only. Fired sync: review cmvqpqq3o0000f4unh734qqbt, $0.5515, 107 s, 6 models (no Sol Pro). Plan `frontend/review-plans/stadium-sync-2026-10-27.json`.
- Judge (Opus 5.5, code only): "Six working pages", ranking Opus, K3.1, DeepSeek, Muse, Terra Pro, Terra. Measured: five of six never empty the section (only K3.1 and DeepSeek do); Opus's own page jams (graded 30) and it ranked itself first.
- User: decks show "Entrants B, C, F" un-substituted. `unblindProse` (lib/roundReview.ts) now handles entrant lists; judge prompt asks for "Entrant A, Entrant D and Entrant E". Verified on the stadium deck slide (model names render) and on 13 string cases. Applies to existing decks at render time.
- Deck: DEFECTS_PER_SLIDE 8 → 5 (user, for readable type on video); stadium deck now 1–5, 6–10, 11–13, checked at 1920×1080.
- Deck ranking slide: score label is now "Auto-graded N" for grade-apply scores and "Host scored N" for hand scores (DeckStat.scoredBy, from the AUTO_GRADE_PREFIX now shared in lib/scoring.ts); pending caption no longer says "host score". Verified on the stadium deck.
