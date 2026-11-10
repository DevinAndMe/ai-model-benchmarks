# Session log — 2026-11-10

## 07:02 db:sync-models follow-up

- Sync added one model: `nex-agi/nex-n2.6` (lineup file
  `frontend/openrouter-model-lineup-changes/20261110-0702.md`).
- The preset audit suggested `anthropic/claude-fable-5.2` as a replacement for
  `anthropic/claude-opus-5.5` in text/vision. User: never suggest Fable as a
  default — too expensive, too many tokens.
  - Cause: the old claude-opus-5 pin that kept Fable out was dated; Fable 5.2
    (listed 2026-11-09) reopened it.
  - Fix: `NEVER_SUGGEST` regex list in `frontend/scripts/presetFreshness.ts`,
    checked in `isCandidate()`. Excludes `anthropic/claude-fable*` from every
    suggestion, permanently, with no date.
  - `pnpm check-presets` after the fix: only the clip-lineup item remains
    (`z-ai/glm-5.3-flash` → `z-ai/glm-5.3-flashx-legal`). Not acted on.

## Nex-N2.6 look-up

- Catalog row: GLM-5.3-Flash fine-tune, ~321B params, agentic (computer use,
  coding, tools). Input text+image (no video, unlike its GLM base), 262k ctx,
  $0.12 in / $0.40 out per M (base GLM 5.3 Flash: $0.15 / $0.50), one provider
  (Nex AGI). Default temp 0.7. HF card `nex-agi/Nex-N2.6` returns 401 (gated).
- No runs recorded yet. Pending: user's decision on whether to run it.

## Nex-N2.6 runs (user approved: "sure, run it")

Scope from user: the 11 rounds in `qwen3.8-max-0902-coding-{first-5,rest}-2026-11-09.json`
plus umbrella (not the-first-soldier), at Nex's max tokens; the 4 Quick Ten composites;
grade everything; then a comparison slideshow modeled on the Ripple65B deck
(tooling recovered at `[local path]`).

Plans (frontend/batch-plans):
- `nex-n2.6-umbrella-2026-11-10.json` — shakedown, session 8d40774d…, maxTokens 235,929, temp 0.3. Dry run ≤ $0.0944.
- `nex-n2.6-coding-11-2026-11-10.json` — 11 items, maxTokens 235,929 each, temp 0.3. Dry run ≤ $1.04.
- `nex-n2.6-quick-ten-2026-11-10.json` — composite-run, host `nex-agi/fp8` (only host), temp 0.7,
  challenge default 32,000 per answer (same protocol as the other rows), maxUsdPerRun 0.40. Dry run ≤ $1.54 at cap.
- Worst case for everything: about $2.70.

Comparison sessions: the 12 coding rounds have graded peers in the cheap class —
deepseek-v4.1-flash-1017 (all 12), gpt-6.1-terra (11), crouton-alpha, Spark Open / Beam /
Nemotron 3.5 Super VL / Inkling (the 8 shared rounds). Base z-ai/glm-5.3-flash has no usable
answer on these rounds (umbrella `error`, escalator `failed`).

### Stop rule (user, 12:2x)
If cut-off or failed results pile up, stop: no video without answers, so don't spend more rounds.
- Umbrella shakedown cut off / empty / failed → do not start `nex-n2.6-coding-11`.
- During the 11: 2 items with `length`, `failed`, `error` or an empty response → `pnpm batch-stop` (never kill).
- Earlier Nex AGI runs: none. Catalog has nex-n1 (2025-12-08, retired), n2-pro/mini (2026-06, retired), n2.5-pro/mini (2026-09-08, still listed), never run here.

### Quick Ten done (composite-run, nex-agi/fp8, 32,000/answer, temp 0.7)
- Pulled Docker images python:3.13-slim and rust:1.99.1-slim (were missing), then `check-composite <slug> --new --write`.
- Tailwind 100.0 · Python 96.7 (1 cut off) · AWS 93.3 · Rust 86.7 (1 empty/cut off; PairsExt 1/3, TreeNode 1/3). Mean 94.2. 118/120 answered. $0.090 total.
- Field means for reference (11-06 log): Spark Open 99.2, Ultra 93.3, Beam 91.7, Inkling 91.7, Nemotron 3.5 90.0, Ripple 82.5.

### Umbrella shakedown passed → 11 rounds started
- Umbrella: `stop`, 96,731 tokens, 39,979 chars, $0.0387, 23m23s (run cmwanlv2c0000scunj7g9ub0h).
- Items in one plan run sequentially, so `nex-n2.6-coding-11` was split into
  `nex-n2.6-coding-part{1,2,3}-2026-11-10.json` (4/4/3 items, worst cases $0.38/$0.38/$0.28) and all three started ~07:42.
  The original 11 plan was re-encoded to UTF-8 (first write was cp1252) and marked superseded.
- Monitor polls dev.db every 30 s and sends `pnpm batch-stop` to all 3 parts at 2 bad items
  (not completed, finish ≠ stop, or < 2,000 response chars).
  Manual stop: `pnpm batch-stop batch-plans/nex-n2.6-coding-partN-2026-11-10.json` for N=1..3.

### Grading
- Grading tools live in `[local path]\` (cdp_run.mjs with OUT moved there; write_rows.cjs backs up to `[local path]\`).
- Umbrella (proposed, not applied): **bad**. Instrumented copy `data/grading/umbrella-in-high-wind/nex-instr/` exposes `__S()`. 3 ramps at 1–2 km/h/s: torn away at 34–35 km/h, never inverted (w_inv 65). Answer claims an inside-out snap before the rip.

### Part 2 locked the database (07:40–07:50)
- Part 2's first item (two-kilobyte-wonder) printed "nothing to answer yet · 0s" with no Run row: executeRun threw and
  `mapWithConcurrency` swallowed the rejection. All three parts had started within the same second (07:40:37–38).
- Its next item (unicorn) said "answering now" but its Run row never became visible, and `BEGIN IMMEDIATE` on dev.db
  failed with "database is locked" for minutes: part 2's connection held an open write transaction.
  Parts 1 and 3 would have lost their results on write.
- 07:50:15: killed part 2's process tree (taskkill /T). The lock freed at once and unicorn's row never appeared
  (rolled back). Its in-flight request may still be billed (≤ $0.094). Parts 1 and 3 kept running; hose saved at 07:5x.
- Likely mechanism: @libsql/client 0.17.2 `transaction()` hands the client's connection to the transaction and
  lazily opens a new one (`this.#db = null`). `PRAGMA busy_timeout = 5000` in src/lib/db.ts is set once, on the first
  connection, so every later connection runs at busy_timeout 0 and fails at once on contention. Not yet proven by a repro.
- Fixed now: batch-run logs a rejected executeRun (`✗ <model> threw before a result: …`) instead of hiding it.
- Pending root fix: re-apply busy_timeout on every new libsql connection (or pass `timeout` through to libsql's
  Database). Until then, run one batch-run process at a time.
- Part 2's 4 rounds (2 KB, unicorn, stadium, tablecloth) will re-run in one process after parts 1 and 3 finish.
- Hose (proposed): **mediocre**. Settles at 20/25 psi, whips at 35 (prediction 30). From rest at 40/50/60 psi it coils at the spigot and stays at 0 J; swept to 60 it slides off the left edge. Length within 0.4%.
  `cdp_run.mjs` patched to accept `file:` URLs (it silently loaded an error page for `file:///…#psi=`).
- Escalator (proposed): **mediocre**. 19 figures, rule-driven, no overlaps; 12 of 19 thrown up to 1,134 px (19 m) above the floor after the press; 13 of 19 still down 30 s after Resume.
- User (mid-run): when a row cannot be committed, keep the result on disk and commit it later. OpenRouter's
  /generation?id= gives tokens/cost but not the text, and the id only arrives with the response. Plan: spool file
  per run in `frontend/data/run-spool/` before any DB write, `pnpm run-recover` to commit leftovers, batch-run runs it at start.

### Run spool built (08:10)
- `src/lib/runSpool.ts`: executeRun writes the model result (plus the run row's challenge/version/session/effort) to
  `frontend/data/run-spool/<runId>.json` before any DB write, deletes it after persistFirstTurn commits, and notes the
  error on the file if the commit throws. Gitignored. `RUN_SPOOL_DIR` env overrides the folder (tests).
- `src/lib/runRecover.ts` + `pnpm run-recover [--dry-run]`: stale file → delete; row missing → recreate then commit;
  row failed/half-written → drop partial turns/artifacts, commit through persistFirstTurn. Skips files < 2 min old.
- batch-run calls recoverSpool at start, before the orphan sweep.
- Tested on a `.backup` copy of dev.db in the scratchpad: stale, recovered, recreated and young-skip all behaved; real DB untouched.
- Not covered yet: composite turns (written per answer), and the busy_timeout root cause (pnpm patch of
  @libsql/client to set busy_timeout on every new connection; do it after the running parts finish, since it needs pnpm install).

### Progress 08:3x
- Answered, all `stop`: umbrella, escalator, hose, contradictory spec, bird, cat, slinky (7 of 12). Part 3 done.
- Part 2 redo started (`nex-n2.6-coding-part2-redo-2026-11-10.json`, same 4 items, spool-protected code) while only part 1 (cybertruck left) runs.
- Proposed grades so far: umbrella bad, hose mediocre, escalator mediocre, contradictory spec very good, bird good
  (joins 0–0.3 px, body never below floor, but FP.sq stays 1.00 though the notes claim squash-and-stretch; max drop 1.65 px/frame).
- Cat (proposed): **excellent**. Room with window light, formant voice timed to spin, AudioContext on click, stages 1–4 read from state, lift 55→225 px, mute works. Sound read in code.
- Slinky (proposed): **good**. Bottom 0.000 mm through 250 ms, 1 mm at 306 ms (step-level); coils invert up to 22.1 mm (~12 px); predicted 0.15–0.20 s.
  `slinky_cross.py` thresholds are px; this page is in meters, so its 1 px onset field read null — measured in mm instead.
- 2 KB (proposed): **very good**. 1,966 bytes measured vs 1,971 reported; four jellyfish; same rule as Terra's 3-byte miss.
- Cybertruck (proposed): **very bad**. `const wGeo` declared twice (lines 483, 516) → SyntaxError, module never runs; page then claims three.js failed to load from the CDN.
- Unicorn (proposed): **bad**. stepTo() returns true at the first waypoint, so 'enter' never crosses the door waypoint; inside never true, unicorn count 0, 0 catastrophes in 229 + 151 served; predicted 1 per ~50.
- Stadium (proposed): **bad**. Calm never clears (3 locked in an arch, 217/220 by 81 s, through 900 s); rush 23.1–23.6 s; column +3.8 s (pred +15); overlap up to 0.19 yd, 59 pairs, against a stated guarantee. Capture timed out (calm-column never empties), measured with stadium2.sh instead.
- Stadium (proposed): **bad**. Calm never clears (3 locked in an arch, 217/220 by 81 s, through 900 s); rush 23.1–23.6 s; column +3.8 s (pred +15); overlap up to 0.19 yd, 59 pairs, against a stated guarantee. Capture timed out (calm-column never empties); evidence.json written by hand, measured with stadium2.sh.
- Kimi K3.1 Pro cat (proposed, for the Nex-vs-Kimi slides): **very bad**. vec3(12.9898,78.233) in a shader → compile error on any GPU; page says the GPU cannot start the shader.
- Tablecloth (proposed): **mediocre**. Predicted <3.3 none, >10.3 all. Measured 2.3→0/7, 3.3→1/7, 11.3→4/7, 25→6/7; repeatable. Probe swept 31–33 (read g=32.2) and gave up before the 60 s settle; measured via physStep loop (cloth.json).

### All 12 coding rounds answered and graded (proposed) — 09:2x
- Totals: 16 Nex runs recorded at $0.456 (12 coding $0.366, Quick Ten $0.090) + the lost unicorn request (≤ $0.094).
  All 12 coding answers `stop`. Spool folder empty at the end.
- Nex coding mean 54.6 over 12; class: Beam 69.4 (8), Nemotron 3.5 56.2 (8), DeepSeek Flash 48.6 (11), Ripple 46.9 (8).
- Nex vs Kimi K3.1 Pro, all 12: W1 L9 T2; 54.6 vs 77.1; $0.37 vs $6.08; 101 vs 49 output tok/s.
- Kimi's cat graded (proposed) very bad for the comparison: `vec3(12.9898,78.233)` shader compile error.

### Deck
- `[local path]\` (README.md there). 39 slides, check_deck 0 issues at 1640x1090, 49 links all 200.
- User asked mid-session for Nex-vs-Kimi slides: price/speed strip, rotating frames from the live captures, 3–4 ✓/✗ items. Built for 8 rounds.
- Wording: Gemini 3.8 Flash draft ($0.0706), 13 corrections in `slideshow/tools/apply_copy_edits.py` (km/h→mph, unsupported Kimi claim removed, unicorn counter name, final 12-round numbers).
- check_deck.mjs now fails content that starts under the title (centered .body hid overflow upward).
- Grading traps added to HOW_TO_GRADE_RESULTS.md.

### Pending
- Johanna's approval of the 13 proposed grades (12 Nex + Kimi cat), then: back up dev.db to [local path], `pnpm grade-apply <slug> --dry-run`, apply, PRAGMA quick_check.
- busy_timeout root fix (pnpm patch @libsql/client so every new connection gets busy_timeout) — needs pnpm install with no node processes holding libsql.
- Runs are private until published.
- Bird grade note corrected and re-applied (label unchanged, good): squash does change (0.76 on hop landings, 0.986–1.057 elsewhere); the first sample read 1.00, cause unknown. Deck ✓/✗ and copy updated.

### Grades applied (user approved) — 09:2x
- Backup: `[local path]` (quick_check ok, 1,689 runs).
- grade-apply dry-run then apply on all 12 slugs: 12 Nex rows + Kimi cat; read back, Nex mean 54.6 over 12; PRAGMA quick_check ok.
- Bird note corrected and re-applied (label unchanged): squash does change; first sample was wrong.

### Fixed copies (user: "one line or even just minor fix") in `[local path]\`
- cybertruck: rename second `const wGeo` → runs, #demo 5000, round ends 5500.
- unicorn: `stepTo` returns `c.wp.length===0` → counted inside, cap holds, 5 catastrophes / 420 drinks (1 per 84; predicted 1 per 50).
- umbrella: tauMax 255 → 510 (2x; 3x and 4x the same) → inside out at 46 km/h, gone near 117–128 km/h.
- stadium: sway base 6 → 12 / 20 tried, calm still 217/220 at 300 s → no fix.
- cdp_run.mjs now awaits promises in evals (needed to wait for a catastrophe).
- Deck: 4 "What a small fix does" slides (rotating original vs fixed frames, diff, links).

### Price slides (user asked after slide 6)
- "What each model costs" on the 7 shared class rounds: Nex $0.40/M, 76k tokens, $0.030/answer, 49.3; Nemotron 3.5 $0.47, 22k, $0.010, 62.9;
  DeepSeek $0.50, 58k, $0.029, 53.6; Ripple $0.60, 39k, $0.023, 43.6; Beam $1.00, 25k, $0.025, 69.3; Kimi $0.49.
- Two cost-per-answer heat tables (cost at Nov 10 list price + grade). Replaced the old "comparison class" slide.
- Deck now 45 slides, 0 layout issues, 52 links OK.

## GLM-5.3-Flash (Nex's base) on the 12 Nex rounds — user: "yeah, run it, and then fix the slideshow"

- Why: the deck had no base-model comparison; GLM-5.3-Flash had no usable answer on the 12 rounds
  (10-28 attempt routed to Relace, umbrella cut off at 30 min / 64,429 tokens / 0 chars, escalator killed).
  Base is Flash, not FlashX (Nex description links zai-org/GLM-5.3-Flash-BF16).
- dev.db backup: `[local path]`. Then umbrella run `cmvsk0icg000098unzukc7qr9`
  (completed/error/0 chars) marked `failed` so the extend repairs it.
- Plans: `glm-5.3-flash-nex-base-umbrella-2026-11-10.json` (shakedown, ≤ $0.118) and
  `glm-5.3-flash-nex-base-coding-11-2026-11-10.json` (≤ $1.30). Nex's settings: 235,929 ceiling, temp 0.3,
  default reasoning, `hostPin: together` (92 tok/s on earlier GLM runs, full ceiling, $0.50/M out).
- One batch-run process at a time (busy_timeout fix still pending). Stop rule: 2 cut-off/failed/empty → batch-stop.
- 10:33 umbrella shakedown started. User (recording the video) asked for speed: the 11 were split into
  `glm-5.3-flash-nex-base-coding-part{1,2,3}-2026-11-10.json` (4/4/3, ≤ $0.52/$0.52/$0.40) and started
  10:36:54, 10:37:59, ~10:39 — staggered ~60 s, not the same second, to avoid this morning's dev.db lock.
  The -coding-11 plan is marked superseded. Stop rule still applies per part.
- 10:42 umbrella shakedown: stop, 88,176 tok, 38,937 chars, Together, 533 s, $0.044. Parts 1-3 running.
- umbrella GLM graded excellent (proposed; rows in _IDEAS/Nex-N2.6/grading-frames/glm/rows-umbrella.json, copied to T:). VS items in data/vs-glm.json.
- hose GLM graded bad (never whips 0-60 psi, tailEMA 0; prediction 20 psi). 2KB (stop, 103,845 tok, 3,475 chars) and escalator (stop, 136,144 tok) landed.
- 2KB GLM graded good (1,887 vs 1,886 reported; body margin gives scrollbars).
- escalator GLM graded bad (all 16 riders fall on the forward escalator with no press).
- unicorn GLM graded very bad (duplicate bwin declaration, SyntaxError on load; same bug class as Nex's cybertruck).

### GLM-5.3-Flash state at usage-limit stop (~11:15)
- Graded (proposed, in each round's grades.json + [local path], rows in
  `_IDEAS/Nex-N2.6/grading-frames/glm/rows-*.json`): umbrella excellent, hose bad, 2 KB good, escalator bad, unicorn very bad.
- Still to grade (runs finishing in parts 1-3 batch-runs, left running): bird, slinky, cybertruck, stadium, tablecloth,
  spec, cat. Same steps: back up grades.json/sheet.png to `_before-glm/`, `pnpm grade-capture <slug> --models z-ai/glm-5.3-flash`,
  read guide + Nex/Kimi rows, measure live with `grading-frames/cdp_run.mjs` (one browser at a time), write rows, write_rows.cjs,
  add ✓/✗ items to `_IDEAS/Nex-N2.6/data/vs-glm.json`.
- Deck: build_deck_data.py has the `glm` model (group "base"); build_deck.py has GLM on base/means/heat/h2h/price/per-round
  slides + a "NEX-N2.6 VS. GLM-5.3-FLASH" section from vs-glm.json, and `--out <file>` for previews.
  Rebuild: `python tools/build_deck_data.py && python slideshow/tools/build_deck.py --out preview-glm.html`; only write
  index.html (no --out) once the user is done recording / approves. Speaker notes for new slides not drafted yet (Gemini pass).
- Then: show the user the grades table, apply only after approval (back up dev.db, grade-apply --dry-run, apply).
- All 12 GLM runs done, $0.677 total. 11 stop; tablecloth finish 'length' at 200,000 tokens (below the 235,929 plan ceiling, so Together likely caps at 200k) — check its response before grading.

### Gemini 4 Carbon 2 KB column: "summarize" reasoning (checked ~afternoon)
- Run `cmwawxlrq0005igunjz0sj1om` (session 3cffe64d…, plan google-carbon-coding-first-5-2026-11-10.json, batch API).
- Stored `Turn.messages`: one user message, the correct two-kilobyte-wonder prompt, no system message. 688 input tokens, same as gemini-4-argon on this challenge. Prompts and challenges are not mixed up.
- rawResponse: content null, finish length / native CONTINUATION, 32,768 completion = 32,765 reasoning tokens, provider Google.
  The 5,778-char `reasoning` is the output of Google's thought-summarizer pass ("Summarize the text below, in the first person…
  bolded header"): its own thinking plus, at the tail, a summary of the real thoughts (a koi-pond demo). Only this one Carbon run
  contains that text (grep for 'Summarize the text below' over all 6 Carbon turns).
- Ceiling: plan asked 131,072 and catalog says 943,718 max completion, yet slinky and 2 KB both stopped at exactly 32,768.
  Something on the Google/OpenRouter batch side caps at 32k; the outgoing request body isn't stored, so not verified which.
- Pending: decide whether to rerun Carbon on slinky + 2 KB (non-batch) to test the 32k cap.

### Gemini 4 Carbon: unicorn, stadium, tablecloth (batch API)
- User asked for "the rest" of Carbon in batch mode. Carbon had 7 of the default 17. Offered 12-set rest (5) or all 10 missing;
  user picked unicorn, stadium, tablecloth only (hose, spec and the 5 default-17 extras left out).
- Plan `frontend/batch-plans/google-carbon-coding-rest-2026-11-10.json`: same settings as first-5 (batchApi, 131,072, temp 0.3,
  default reasoning, retries 0). Dry-run worst case ≤ $0.656 per column, ≤ $1.97 total.
- 12:09 submitted, 3 separate batches (unicorn, batch-1794330564-SMN3D5WTcnnnKSc7oyXS stadium, batch-1794330570-1NPGFqwr5JhohPK0hEpt tablecloth).
  Runs sit at status "queued". Collect with `pnpm batch-poll`. Ledger: frontend/data/batch-runs/google-carbon-coding-rest-2026-11-10.json.
- Pending: batch-poll; check each finish reason / completion tokens for the 32,768 cap.
- Limit reset; user asked for bare-bones mode: the other 7 rounds got light grades from captures only (rows-light.json):
  bird good, slinky very good, cybertruck very bad (SyntaxError on load), stadium good, spec very good, cat very good;
  tablecloth ungraded (cut off at Together's 200,000 cap, no page). GLM mean 58.2 over 11; on the 11 both graded Nex 55.0,
  GLM 58.2, Nex 5 wins / 3 losses / 3 ties.
- OpenRouter list price for z-ai/glm-5.3-flash fell to $0.0399 / $0.0784 per M (catalog 16:36 UTC); runs were billed at
  Together's $0.50. Footnotes on base and vsg-intro slides say so.
- Deck preview `_IDEAS/Nex-N2.6/slideshow/preview-glm.html`: 57 slides, check_deck 0 issues (gallery images shrunk,
  spec body shortened in apply_copy_edits.py). check_deck.mjs reads DECK_FILE env for the file to check.
  index.html NOT rebuilt (user recording). No speaker notes for the new GLM slides. Backup [local path].
- Pending: user approval of GLM grades before grade-apply; promote preview to index.html when user says.
- User: "go apply, and swap the preview in as index". dev.db + WAL backed up to [local path]);
  grade-apply on 11 rounds (dry runs touched only GLM rows); 11 GLM grades, mean 58.2; quick_check ok.
- Deck index.html rebuilt from applied grades (identical to the preview), check_deck 0 issues, check_links 73 links / 87 buttons / 0 failed.
  Old index saved as [local path]. README sections updated.

## GLM-5.3-Flash on the four Quick Ten composites (user: "can you run GLM 5.3 flash on our ten-pack challenges", then compare to Nex and add to the deck, plus a deck review)
- Plan `frontend/batch-plans/glm-5.3-flash-quick-ten-2026-11-10.json`: same sessions, temp 0.7, 32,000/answer and no thinking field as Nex's Quick Ten row.
  Host `together` (host of GLM's 12 coding rounds; $0.15/$0.50 per M). Dry run ≤ $1.93 for 4 runs, ceiling $2.10, maxUsdPerRun $0.52.
- Started ~(see run output) in background; output in scratchpad glm-qt.log. After it: `pnpm check-composite <slug> --new --write` per topic.
- First start failed (log redirect pointed at a non-existent relative path; nothing ran). Restarted 13:59; Tailwind done: 30/30, 0 cut off, $0.0105.
- Deck work (`_IDEAS/Nex-N2.6`, backup of pre-edit files at [local path]):
  - build_deck.py: GLM priced at Together ($0.15/$0.50, the host its runs used) on price/base/vsg slides; the $0.078 list price is Relace,
    max output 131,072 < 3 of GLM's 12 answers (escalator 136,144, spec 154,080, tablecloth 200,000). Footnotes say so.
  - GLM added to Quick Ten bars; qt-topics is now Nex vs GLM by topic (FACTS["qtNexGlm"] footnote filled after check-composite).
  - "SAY THESE ON CAMERA" slide retitled "LIMITS OF THESE RESULTS" (title showed on screen); added "7 of GLM's 11 grades from screenshots only".
  - 3-up round galleries: caption font shrunk, no wrap ("GLM-5.3-/Flash", "very/good" wrapped).
  - Stale notes found: base (still says GLM errored on umbrella / failed escalator), r-umbrella (km/h), means/means8/h2h/price/cover/summary/r-* omit GLM,
    vsg-* have none. Gemini pass: writers/prompts/02_notes.md on a subset spec writers/slide_spec_02.json.
- GLM Quick Ten done 14:05, $0.159 (plan worst case $1.93). check-composite --new --write on all four:
  Python 90.0 (round_half_up 0/3, all three empty: cut off at 32,000), Tailwind 96.7 (corner-badge 2/3), Rust 90.0 (Fib 1/3, PairsExt 2/3), AWS 100.0. Mean 94.2 —
  same as Nex (96.7/100/86.7/93.3 = 94.2). Cost GLM $0.159 vs Nex $0.090. (A `--failures` pass was stopped: it re-grades the whole session in Docker, writes nothing.)
- Gemini 3.8 Flash notes pass: thread notes2 ($0.14), 34 slides. Fact-checked against deck-data.json / vs-glm.json; corrections in NOTES2_EDITS
  (price notes rewritten, 4-decimal prices rounded to 3, umbrella mph restored, tablecloth adds GLM's 200k cut-off, 2 KB and cat GLM items, limits items).
- index.html rebuilt: 57 slides, check_deck 0 issues, check_links 73 links / 87 buttons / 0 failed. Backup before/after: [local path]).
- Pending: the vsg-* notes are new (none before) — user may want to read them before recording.

## ERNIE-5.5-Flash-Preview shakedown (user: "set up the 5.5 Flash shakedown", escalator first, effort high)
- Source: lineup-change file `frontend/openrouter-model-lineup-changes/20261110-1547.md` (2 Baidu models added). Researched both:
  5.5 Flash Preview = 280B total / 14B active MoE, 1M ctx, $0.28/$1.13, max completion 921,600, one host (Baidu); base weights on HF Nov 5.
  ERNIE-Light-DT-1.0 = GLM-derived + Baidu Sparse Attention, $1.13/$3.94. No published benchmarks for either. No ERNIE runs in dev.db before today.
  Light-DT not run (user only asked for 5.5 Flash).
- Plan `frontend/batch-plans/ernie-5.5-flash-preview-shakedown-2026-11-10.json`: escalator, umbrella, cybertruck; effort high, 131,072 ceiling
  (same as Carbon today), temp 0.3, retries 0, synchronous. Dry run worst case $0.4448. Started in background, log in scratchpad ernie-shakedown.log.
- Stop rule: 2 cut-off/failed/empty items → `pnpm batch-stop`.
- Follow-up if it delivers: the other 7 rounds Carbon ran today (bird, slinky, 2 KB, cat, unicorn, stadium, tablecloth), as 2 plans in parallel
  (user asked). busy_timeout root fix has NOT landed (see parallel-batch-runs memory); start the second plan after the first has its first run row, not in the same second.
- Escalator done: run cmwb63p190000fgunga112olr, stop, 73,190 out (67,722 reasoning), 13,203-char complete HTML, $0.0828, host Baidu.
- User: escalator page is blank, 'Identifier 'H' has already been declared'. User decides after umbrella whether to continue; if umbrella also errors, likely drop ERNIE.
- Escalator cause: `const W=cv.width, H=cv.height` (line 5) and `const H=1/120` (line 251, timestep) in one scope; node --check SyntaxError. Umbrella done: run cmwb690hy0003fgunknb240sl, stop, 52,484 out, 26,160-char HTML, $0.0594, node --check passes. Awaiting user's look at umbrella before the follow-up 7.
- Cybertruck done: run cmwb6cowo0006fgunetjdpdar, stop, 55,982 out, 31,527-char HTML (three.js r128 CDN), $0.0635, node --check passes. Shakedown total $0.2057 of $0.4448 worst case; all 3 finish stop. Follow-up part1/part2 plans written + dry-run ($0.5932 / $0.4448), not started.
- User: umbrella and cybertruck work and look fairly good; start the other 7. Part1 started, its bird run row (cmwb6i6x700001ounna7ift2k) appeared after ~12 s, then part2 started. Logs in scratchpad ernie-part1.log / ernie-part2.log. Stop rule still applies across both.
- Follow-up so far: unicorn stop 43,366 $0.0492 (31.8 KB, parses); bird stop 74,683 $0.0845 (30.8 KB); stadium stop 37,272 $0.0423 (21.5 KB); slinky stop 68,748 $0.0779 (9.5 KB); 2 KB stop 34,755 $0.0395; tablecloth run cmwb6oc9l0006nounoiedh52k LENGTH at 131,072, all reasoning (131,076), empty answer, $0.1483. 1 cut-off (threshold 2), not stopped; cat still running.
- Cat: run cmwb6tjyq00091oun1nq4rapf finish 'error' from Baidu after 122,489 reasoning tokens, no content (gen-1794345228-KyCF3uUrlp8Mv6Ty9Chf). usage.cost 0 (OpenRouter did not bill; upstream_inference_cost listed $0.1386). It was the last item, so the 2-failure rule had nothing left to stop.
- ERNIE totals: 10 runs, $0.6472 recorded. 8 pages parse (umbrella, cybertruck user-checked OK), escalator SyntaxError, tablecloth + cat no answer. Both parallel plans finished, BEGIN IMMEDIATE ok afterward, run-spool empty (no lock repeat).
- Pending: grading the 8 pages (grade-round), user's video decision. Light-DT not run.
