# Session log 2026-11-12

## Gemini 4 Hydrogen on the coding set + Kimi K3.1 Pro gaps (user: "a new model dropped ... gemini 4 hydrogen! We have to run it on our coding tests"; Kimi K3.1 Pro now has a batch endpoint, check with user before re-running)
- Catalog: `google/gemini-4-hydrogen` and `moonshotai/kimi-k3.1-pro:batch` were already synced today (lineup file `frontend/openrouter-model-lineup-changes/20261112-1316.md`).
  - Hydrogen: created 2026-11-12, $1.50 in / $7.50 out per M, 1,049k ctx, max out 943,718, text+image+file+audio+video -> text. Description: "high-efficiency workhorse model of the Gemini 4 family ... agentic workflows, coding and multi-model routing". General-purpose, fits the coding set. No `:batch` row, so it runs synchronously.
  - Kimi `:batch` row: $0.70 in / $6.00 out per M vs sync $0.2375 / $8.79. Output 32% cheaper, not half; input dearer.
- Current coding set = the 12 rounds Nex-N2.6 ran on 11-10 (escalator, umbrella, bird, slinky, cybertruck, 2 KB, cat, unicorn, stadium, tablecloth, hose, contradictory spec); Carbon ran 10 of them (no hose, spec). Session ids from `batch-plans/nex-n2.6-coding-part{1,2,3}-2026-11-10.json` + `nex-n2.6-umbrella-2026-11-10.json`.
- Kimi K3.1 Pro (dev.db): completed `stop` runs on all 12 (10-23 / 10-26), all graded. No coding gap.
- Kimi K3.1 Pro Quick Ten: 0 runs on all 4 topics (python, tailwind, rust, aws). Sessions from `batch-plans/glm-5.3-flash-quick-ten-2026-11-10.json`.
  `scripts/composite-run.ts` has no batch-API path, so Quick Ten for Kimi would be synchronous unless that is built.
- Carbon on the batch API (11-10) stopped at exactly 32,768 tokens on slinky, stadium, 2 KB (`length`); the batch path may cap output at 32k. Matters for any batched coding rerun, not for Quick Ten (32,000/answer).
- Settings for Hydrogen = Carbon's: 131,072 ceiling, temp 0.3, provider-default reasoning (no effort field), retries 0. Shakedown on umbrella first, then the other 11.
- No batch-run/composite-run process running at start.
- Kimi plan written but NOT run: `frontend/batch-plans/kimi-k3.1-pro-quick-ten-2026-11-12.json` (host moonshotai/mxfp4 = $2/$10 per M; all 19 completed Kimi runs used Moonshot AI). Dry run ≤ $38.00. User: skip Kimi.
- Hydrogen shakedown (umbrella, sync): run cmwdvk04d0000jkun9ewsw80g, `stop`, 408 in / 33,729 out, $0.2536, 213 s, host Google, 69,039-char page ending in </html>. Ledger data/batch-runs/gemini-4-hydrogen-shakedown-2026-11-12.json.
- `google/gemini-4-hydrogen:batch` appeared on OpenRouter during the shakedown: $0.75 / $3.75 per M (half). User: "use that to save me money".
- dev.db backup [local path] (quick_check ok), then `pnpm db:sync-models` (the user also ran it). Catalog now has the :batch row. Preset report: gemini-4-argon outranked by hydrogen in text/vision/clip/judge slots; glm-5.3-flash vs flashx-legal (clip). Not acted on.
- `batch-plans/gemini-4-hydrogen-coding-rest-2026-11-12.json` switched to batchApi: dry run ≤ $5.41 for 11 (sync would be ≤ $10.82).
- Open risk before submitting: Carbon batched stopped at exactly 32,768 on 3 of 10; Hydrogen's sync umbrella already used 33,729. If the batch path caps at 32k, several Hydrogen columns come back cut off, and a submitted batch can't be cancelled.
- Slinky probe submitted ~13:3x (plan gemini-4-hydrogen-batch-probe-slinky-2026-11-12.json, ≤ $0.49); rest plan trimmed to 10 items, ≤ $4.92. Collecting with `pnpm batch-poll --watch=120` (log scratchpad hydrogen-poll.log).
- Slinky probe landed: run cmwdwsnlv0000coun5xh685fn, `stop`, 1,372 in / 37,557 out, $0.1419 billed, 22,374-char page ending </html>. No 32k cap on Hydrogen's batch path. Submitting the other 10 batched (user's rule).
- Other 10 Hydrogen rounds submitted batched (10 queued). Poller: `pnpm batch-poll --watch=300` (scratchpad hydrogen-poll2.log).
- User asked again: run Kimi K3.1 Pro on the 10-packs in batch mode?
  - Blocker: runExecution refuses composite challenges for the batch API ("a composite challenge sends each question separately"); composite-run has no batch path. Needs building: 30 requests per run, batch-poll assembling them into one composite run.
  - `moonshotai/kimi-k3.1-pro:batch` endpoints: only `sail-research/fp4` ($0.70 / $6.00). Kimi's 19 completed runs were all Moonshot AI (mxfp4, $2 / $10). Sync sail-research/fp4 is $1.40 / $9.35.
  - Worst cases at 32,000/answer × 120 calls: batched ~$23.1; sync Moonshot $38.00 (plan cap); sync Sail fp4 ~$36.
- User: skip Kimi 10-packs for now, asked why so expensive, mxfp4 vs fp4, why assemble; wants other options to discuss (e.g. fewer tokens).
  - Measured Quick Ten usage, 8 larger models (Muse Spark Open, Nemotron Ultra, Beam, GLM-5.3-Flash, Nex, Inkling, ERNIE, Gemini 3.8 Flash): 8,512-169,584 output tokens per topic (30 calls); largest single call 32,000 (cap) on 5 runs.
  - Composite spend cap (`maxUsdPerRun`): checked before each question is sent, runExecution.ts:894; COMPOSITE_CONCURRENCY = 4, so up to 4 in-flight calls can overshoot the cap (≤ 4 × $0.32 at Moonshot).
  - Proposed (not run): AWS alone first, 32,000/answer, maxUsdPerRun $1.00, plan concurrency 1 → worst ≈ $2.29.
- Hydrogen 10 batched: poller relaunched as tracked background job (scratchpad hydrogen-poll3.log); first `&` poller died with its shell, nothing lost.
- Hydrogen batched 10 all settled by ~19:3x. 11 of 12 rounds `stop` with complete pages (24,610-57,994 out tokens). Total Hydrogen spend $2.0667 over 12 runs.
- two-kilobyte-wonder: `length` at exactly 65,536 completion tokens (65,533 reasoning, no reasoning text returned, content empty), native_finish_reason CONTINUATION, $0.2463. Plan asked 131,072.
  Same pattern as Carbon batched (stopped at exactly 32,768 on 3 of 10). Highest Hydrogen sync answer so far 33,729, so it is not yet known whether the 65,536 stop is the batch path or Google's own output limit for this model.
- Pending (user's call): rerun 2 KB synchronously (≤ $0.98 at 131,072); grading the 11 pages (grade-round, read HOW_TO_GRADE_RESULTS.md first).

## Grade Hydrogen + Carbon, deck like ERNIE (user: "auto-grade and compare with the carbon model? Or ... argon? similar to ... [local path]")
- Coverage (dev.db): no grades for Argon, Carbon or Hydrogen on any of the 12 rounds.
- User decisions: compare with Carbon; no reruns (Hydrogen 2 KB and Carbon slinky/stadium/2 KB stay empty, shown with the reason).
- Pages to grade: Hydrogen 11 (all but 2 KB), Carbon 7 (escalator, umbrella, bird, cybertruck, cat, unicorn, tablecloth). Hose and spec: Hydrogen only (Carbon never ran them).
- Deck folder will be [local path], tools copied from ERNIE-5.5-Flash. Deck build must end with the audio-check injector (global CLAUDE.md).
- dev.db not touched for grading yet. Grading folders backed up to `data/grading/<slug>/_before-hydrogen/` (12 rounds). Helpers in [local path] (write_rows.cjs → [local path], cdp_run.mjs → realtime/).
- Captures: one background loop, rounds in sequence (scratchpad captures.log). My live CDP checks ran while later captures were going, so capture fps numbers from those rounds may be low; no grade here rests on fps.
- Umbrella (proposed, written to grades.json): Hydrogen tech good + look very good = 78 very good (snap-through inversion at ~30 m/s, never recovers while held at 12/5/0 m/s, disclosed). Carbon tech bad + look bad = 30 (inverts only ~0.25 s before the grip fails at ≥95 km/h; 0 inverted samples held at 60/70/80; umbrella lost 1.5 s after load at 10 km/h; answer claims Force 7-8 inversion).
- Escalator (proposed): Hydrogen very bad + very bad = 10 (first frame dt=0 → invDt Infinity → all riders NaN, 362,160 NaN draw calls; readout '18 upright' unchanged; same bug as ERNIE take 2). One-line-fixed copy `[local path]` runs (16/18 up at 1.5 s, 14 down 6 s after reverse); not graded.
  Carbon tech bad + look good = 50 mediocre (Standing 0/18 in normal ascent before any press, figures flung midair; 0/18 standing 30 s after restore).
- Bird (proposed): Hydrogen very good + very good = 85; Carbon very good + very good = 85 (both miss check 2: same paper/sun-disc/cardboard/cypher staging as each other).
- Cybertruck (proposed): Hydrogen very bad + very bad = 10 (closed stand-tier cylinders: cap discs cover the arena, camera sees no truck; state, #demo, P all work; one-word fix false→true in fixed/cybertruck-fixed.html). Carbon excellent + very good = 90.
- Cat (proposed): Hydrogen excellent + very good = 90. Carbon very bad + very bad = 10 (shader compile error, 'active' reserved word, black page).
- Unicorn (proposed): Hydrogen excellent + mediocre = 73 good (62 events / 2,704, gap 43.6 vs pred 40-42; shop and counters below the fold at viewer size). Carbon excellent + very good = 90 (47 / 2,278 = 48.5 vs pred 45-55). Live runs 180 s each, one browser at a time (capture loop running alongside).
- Tablecloth (proposed): Hydrogen good + good = 70 (pred 2.78 / 15.89: 1.8 → 0/7 ✓, 16.9 → 6/7 salad plate falls ✗, all stay from 18). Carbon good + very good = 78 (pred 1.8 / 13.8: 0.8 all fall ✓, 14.8 → 5/6 ✗; no result banner at 0.8 and 25 ft/s, settle test never satisfied).
- Slinky (Hydrogen only; Carbon empty at 32,768): excellent + good = 83 very good (bottom onset 350 ms vs pred 320-340; 0 coil crossings at 1x and 0.05x).
- Stadium (Hydrogen only): bad + good = 50 mediocre (calm 210.5 s, rush 124.0 s vs pred +25 s; rush+column jams, 38/220 at 600 s; calm+column 196.8 s).
- Hose (Hydrogen only): good + very good = 78 (pred 25 psi; 20/30/35 settle, 40 starts after 16-24 s, 45 sustains; length 4.500 m).
- Spec (Hydrogen only): very good + excellent = 90 (both contradictions named; badge 12 JS on/off; euro labeled offline ref rate; no JS-off dollar total, stated). Bug-scan syntax error is a false positive (<script> inside the HTML comment).
- Proposed totals: Hydrogen mean 65.2 over 11 (2 KB empty). Carbon mean 61.9 over 7. On the 7 both answered: Hydrogen 59.4, Carbon 61.9; Hydrogen 2 wins (umbrella, cat), Carbon 4 (escalator, cybertruck, unicorn, tablecloth), 1 tie (bird).
- All rows in grades.json (gitignored) + [local path]. Row files: [local path]*.json. Not applied to dev.db yet: waiting for the user.
- User approved the grades as proposed. Backup [local path] (quick_check ok, no dev.db-wal). `pnpm grade-apply <slug> --dry-run` on all 11 rounds: exactly the 18 proposed rows would change, every other model unchanged (ERNIE hand grades on umbrella and bird left alone). Applied for real: 18 rows set.
- Read back from dev.db: Hydrogen 11 graded, mean 65.2; Carbon 7 graded, mean 61.9. PRAGMA quick_check ok.
- Pending: deck in [local path] (tools from the ERNIE deck, ending with the audio-check injector). Not started; waiting for the user.

## Gemini 4 Hydrogen deck (user: "create a slideshow ... in [local path], similar like ... ERNIE-5.5-Flash comparing ERNIE against GLM 5.3 Flash")
- Template: [local path] (README; tools/build_deck_data.py, slideshow/tools/build_deck.py, live.js, deck.css/js, check_deck.mjs, check_links.py, apply_copy_edits.py, tools/gemini.py).
- Head to head: Gemini 4 Carbon (user's pick for grading). Class = models at $4-10/M output on the current set: Terra, Terra Pro, Kimi K3.1 Pro, Spark Open, Inkling. References: ERNIE, GLM-5.3-Flash, DeepSeek Flash, Opus 5.5.
- 12 rounds (hose and spec added; Carbon never ran them). No Quick Ten section (Hydrogen has no Quick Ten runs).
- Batched runs have no durationMs (all Carbon, 11 of 12 Hydrogen), so no tokens/s slide; only the umbrella shakedown has a time (213 s).
- Grade notes for the ✓/✗ lists: frontend/data/grading/<slug>/grades.json (dumped to scratchpad g4notes.txt).
- Built: [local path], 38 slides + audio-check gate (injector run). README in the folder lists sections and the rebuild steps.
  - Tools copied from ERNIE (deck.css/js, live.js, check_deck.mjs, check_links.py repointed; gemini.py). New: tools/build_deck_data.py (runs filtered to each round's pinned session), slideshow/tools/build_deck.py, apply_copy_edits.py, data/vs-carbon.json (✓/✗ from grade notes).
  - Data check: Hydrogen 65.2 / 11, Carbon 61.9 / 7; on 7 both graded 59.4 vs 61.9, Hydrogen 2-4-1. Class means: Terra Pro 80.5, Kimi 77.9, Spark 76.9, Terra 70.9, Inkling 54.4; Hydrogen ranks 5 of 7 among Carbon + class.
  - Wording: Gemini 3.8 Flash draft $0.0677. All numbers checked (515,774 tokens, $2.0669, 41,908 vs 24,052 tokens/answer, 36,733 tokens and $0.2763 per answer). 14 slides' wording corrected (list in apply_copy_edits.py docstring), e.g. stadium body said the rush beat the prediction; the answer predicted slower.
  - check_deck at 1640x1090: 0 issues. Contact sheets reviewed by eye.
  - Not done: check_links.py (dev server not running on 3058); live grades fall back to build-time values until it runs.
  - Backup [local path] (23 MB; _IDEAS folder is not in git).
