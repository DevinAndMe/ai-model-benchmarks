# Session log 2026-11-11

## ERNIE-5.5-Flash-Preview: re-run the failed rounds? + Quick Ten (user asked: raise the ceiling? cost? thoughts?)
- Yesterday's state: SESSION_LOG_20261110.md "ERNIE-5.5-Flash-Preview shakedown" section; plans `frontend/batch-plans/ernie-5.5-flash-preview-*-2026-11-10.json`
  (effort high, 131,072 ceiling, temp 0.3). 3 of 10 rounds have no usable page: escalator (SyntaxError, duplicate `const H`), tablecloth (length), cat (error).
- Read the stored reasoning from Turn.rawResponse:
  - Tablecloth: a loop, not a long think. The last stretch repeats "Need if object is on table and cloth is moving, but cloth is not under it, table friction. Good." 63+ times.
    A higher ceiling buys more repetitions.
  - Cat: no repetition (top 120-char chunk appears 2x); still designing stage effects when it ended. finish_reason "error", native_finish_reason null,
    content null, after 302 s. usage.cost 0 (not billed).
  - Durations: cat 302 s, escalator 243, tablecloth 237, bird 228, others 88-198. Throughput 295-554 tok/s.
    The 302 s error suggests an upstream ~300 s limit at Baidu (one data point). App has no 300 s timeout on chat calls (only IMAGE_SCRIPT_TIMEOUT_MS for image scripts).
    At 300-550 tok/s, a 300 s window holds ~90k-165k tokens, so a ceiling above 131,072 would rarely be reachable on this host.
- Challenge defaultMaxTokens: escalator 64,000, tablecloth 128,000, cat 200,000 (plans overrode to 131,072).
- Quick Ten reference protocol: `frontend/batch-plans/glm-5.3-flash-quick-ten-2026-11-10.json` (composite-run, temp 0.7, 32,000/answer, no thinking field, 4 topics).
- Nothing started yet; waiting on the user's choice.

### Escalator with the bug fixed (user: "try a couple fixes so I can see what it WOULD have looked like")
- Original page exported from run cmwb63p190000fgunga112olr to scratchpad `ernie-escalator/original.html` (not changed in the DB).
- One fix: the timestep `const H=1/120` (line 275) renamed to `DT`; it clashed with `const W=cv.width, H=cv.height` (line 29). File `[local path]`.
- Real-time capture (scratchpad `cdp_shots.mjs`, Chrome over DevTools; `--virtual-time-budget` screenshots are useless here, the dt clamp slows the sim): no console errors.
  Before: 18 stick figures riding up. 1 s after REVERSE: 0 upright, 18 down, speed -150 px/s. 6 s: all 18 piled at the bottom landing, some limbs past the left end.

### Paid ERNIE slug gone, :free live
- 09:4x: `/api/v1/models` lists only `baidu/ernie-5.5-flash-preview:free` (and Light-DT); the paid slug's /endpoints is empty.
- Probe of :free with this app's key (env OPENROUTER_API_KEY; frontend/.env has it empty): stop, "ready", host Baidu, cost 0. Not gated like some :free slugs.
- User: "while we have the free endpoint, try running everything on it."
- dev.db backup: [local path]. `pnpm db:sync-models`: :free added, paid slug retired (availableOnOpenRouter 0),
  lineup file 20261111-0951.md. Its preset report flags [clip] glm-5.3-flash vs glm-5.3-flashx-legal (not acted on).
- Plans: `batch-plans/ernie-5.5-flash-preview-free-redo-3-2026-11-11.json` (cat, tablecloth, escalator; effort high, 131,072, temp 0.3, same as yesterday)
  and `batch-plans/ernie-5.5-flash-preview-free-quick-ten-2026-11-11.json` (composite-run, host baidu, temp 0.7, 32,000/answer, no thinking field). Both dry-run $0.
- Started ~09:55 chained (redo, then Quick Ten) — one dev.db writer at a time. Logs: scratchpad ernie-free-redo.log, ernie-free-qt.log.
- Stop rule not applied to the redo plan: all 3 items are known-hard retries at $0 and ERNIE already has 7 working pages.
- After Quick Ten: `pnpm check-composite <slug> --new --write` per topic — Docker, so wait until the other session's ffmpeg encode (PatronusAI build_cut.py) is finished.

### Results (redo + Quick Ten), all $0
- Redo (09:53-10:05): cat run cmwc8nywl00007kunr8jnqksw `error` again at 194 s, 69,509 tokens, reasoning has a 166x repeated chunk.
  Tablecloth cmwc8s8va00027kunl3mrt3yb `length` at 131,072 again, one sentence ("Need if it falls, it may hit floor.") ~1,181x.
  Escalator cmwc8y39n00047kun1lje127d `stop`, 51,025 tokens, 11.5 KB page, parses, no console errors, but no riders visible.
  batch-run printed ✓ for all three; it doesn't flag `error`/`length`.
- Escalator take 2 cause: `abx=((beltV-prev)/dt)*cosT` with dt=0 on the first frame → NaN lean on every rider → nothing drawn.
  One-line fix (`dt>0?…:0`) → scratchpad `ernie-free/escalator-take2-fixed.html`: 18 colored riders, all down within 1 s of reverse, pile past the bottom landing by 6 s.
- Quick Ten first pass: 27 of 120 questions got Baidu 429 "temporarily rate-limited upstream" (Python 16, Rust 11).
- `composite-run --fill` bug: it picked every completed run in the shared sessions (would have re-sent gpt-oss-20b's 52 missing questions, paid) and summed all
  their spend ($4.40) against this plan's $0.10 ceiling. Fixed in scripts/composite-run.ts: fill only runs whose entrantKey matches a plan entrant.
  Verified with dry runs (ERNIE plan: 2 runs; GLM plan: 0). Two fill passes answered all 27.
- Docker Desktop was not running (Tailwind/AWS graded without it); started it. Other session's ffmpeg had finished; CPU 25%, 44.8 GB free.
- check-composite --new --write: Tailwind 100.0, AWS 96.7 (one item 2/3), Python 100.0, Rust 93.3 (one item 1/3, 1 empty). Mean 97.5.
  Reference: Spark Open 99.2, Nex 94.2, GLM 94.2, Ultra 93.3, Beam 91.7.
- Pending: user's video decision; grading ERNIE's 8 working pages (grade-round); whether to record cat/tablecloth as failures; preset report (glm flashx-legal).

## ERNIE video (user: "yeah, I do want to record the video.")
- Coverage on ERNIE's 10 rounds (dev.db): graded on all 10 = Kimi K3.1 Pro 79.0, Nex 52.0; Opus 5.5 85.6 (9), GLM-5.3-Flash 58.3 (9), DeepSeek V4.1 Flash 53.1 (8).
  Gemini 4 Carbon ran the same 10 on 11-10, ungraded.
- User decisions: head-to-head reference = GLM-5.3-Flash. Escalator: grade both takes as they ran, link the one-line-fixed copies (ungraded), like Nex's fixed/.
- Grading backups: data/grading/<slug>/_before-ernie/ (grades.json + sheet.png) for the 8 rounds.
- Captures held: the other session started a 1440p ffmpeg render (CPU 51%); captures measure fps/timing, so they wait for it to finish.

## User feedback on auto-grading (Nex video transcript) + regrade-in-window feature
- Read `[local path]` (flattened to scratchpad nex_transcript.txt) and GENERATED_SLIDES.txt.
- Built: the grade window's six-step scale is clickable (GradePill `onRegrade`), with an optional reason and "Save as my grade".
  `handGradeNotes()` in src/lib/scoring.ts drops the AUTO prefix (so grade-apply leaves the run alone), puts the user's "Why" first,
  and keeps the auto findings under "Auto-grade it replaced: <label>, <date>" with its Why line renamed. Wired in ArenaView's column pill and large-view pill.
- Fixed: the large view's rating bar saved the auto note verbatim, so a picked label still read as AUTO and grade-apply would overwrite it; it now converts too.
- Verified: tsc clean for the 3 files; tsx test on Nex's umbrella note; dev-server check (gpt-6.1-terra umbrella pill → picker + reason box), nothing saved.
- ERNIE grading paused mid-unicorn (16x run sampled; label lines only, values not captured). Proposed grades so far, not written:
  umbrella very good, cybertruck good (HUD never updates: clock 0:20 / score 5000 all round; state ends at ~20 s, final 5,704),
  bird very good, slinky good (bottom 567 ms vs predicted 0.25-0.45 s; 32 pairs cross, 6.75 px), 2 KB very good (1,917 vs 1,919),
  escalator take 1 very bad (SyntaxError), take 2 very bad (NaN riders never drawn).

## Why the user's view differed from grading screenshots (resolved)
- Displays: LG 2560x1440 at 150% (Windows "monitor 1", the one she uses) and a 3440x1440 ultrawide (not used for this).
- Chrome Preferences: per-host zoom localhost = 175% (Default and Profile 6), 127.0.0.1 = 80%. Chrome zoom is per host, and the Open tab
  was a window written by the Arena, so it shared localhost's 175%: DPR 2.625, page window ~975x470 CSS px.
- Reproduced at 975x470 / DPR 2.625 in the Open-tab shell: GLM umbrella figure behind its control panel; Nex bird small at the bottom behind
  its six move buttons. DPR 1 vs 1.5 at the same CSS size changed nothing. Both pages handle resize events, so the start size isn't the issue.
- NVIDIA: one nvlddmkm event 153 in 30 days (2026-10-15); driver 32.0.16.2114 dated 2026-10-26.
- User decisions: re-grade GLM-5.3-Flash with the new method too; Open loads pages from the other host name.
- Built: src/app/page-shell/route.ts (static shell; accepts the page by postMessage only from the opener on localhost/127.0.0.1 at
  the same port; same sandboxed frame + layout-before-srcdoc) and openPageInTab() opens it on the other local host name. Deployed site
  keeps the old path. Tested: localhost Arena → Open → tab at http://127.0.0.1:3058/page-shell, iframe sandbox allow-scripts, srcdoc 15,465 chars.
- Memory: chrome_localhost_zoom_175.md.

## Grading pipeline v2 + ERNIE/GLM re-grade (proposed, not applied)
- Built (committed): grade-capture viewer scenario (975x470 @2.625, loaded through an Open-tab shell: GLM's umbrella draws NO scene when
  loaded directly at that size, draws it with the figure behind the controls inside the frame), 12-frame grids, bug scan (node --check per
  script, canvas NaN counter, unchanged on-screen numbers); grade-apply tech+look 50:50; skill + HOW_TO_GRADE updated; deck-scores API.
- Bug scan hits: ERNIE escalator t1 SyntaxError line 251 (H); t2 316,512 NaN draw calls; ERNIE cybertruck unchanged "0"/"1:30";
  GLM cybertruck line 646 `if (s.life <= ){`; GLM unicorn line 629 duplicate bwin.
- Measurements: ERNIE slinky bottom 567 ms (pred 0.25-0.45 s), 32 pairs cross 6.75 px; GLM slinky bottom 383 ms (pred 380), all 47 pairs cross
  (named). ERNIE unicorn 16x 180 s: 574 served, 15.2% unicorns, 1 catastrophe (pred 1 per ~60). Stadium (own step fn): ERNIE calm 68.9 / rush 37.4 /
  rush+col 36.5 / calm+col 63.4 s; GLM 82.2 / 39.0 / 40.3 / 64.7 s.
- Rows: [local path] → grades.json (backup [local path]).
- Proposed (tech + look → score): ERNIE escalator 10, t2 10, umbrella 85, cybertruck 78, bird 90, slinky 70, 2 KB 90, unicorn 78, stadium 70 → mean 71.4 (8).
  GLM escalator 40, umbrella 63, cybertruck 10, bird 85, slinky 90, 2 KB 83, unicorn 10, stadium 60 → mean 55.1 (old-method mean on the same 8: 55.0).
  ERNIE vs GLM: 6 wins, 2 losses (escalator, slinky).
- Deck folder [local path] (not in git): tools copied from Nex, build_deck_data adapted, live.js + deck.js slidechange event.
- Pending: user approval to apply; deck build; Gemini wording pass.

## Grades applied + ERNIE deck built
- dev.db backup (sqlite backup API, includes WAL): [local path]; quick_check ok.
- grade-apply on 8 rounds: only ERNIE (paid + :free escalator) and GLM rows changed; values as proposed. deck-scores returns them.
- Deck [local path] (README there): 40 slides, live grades via live.js + deck-scores (verified: notes "live grades",
  cover 71.4, rank 1 of 7, h2h 6,2,0). check_deck 0 issues at 1640x1090; check_links 39 links / 57 buttons / 0 failed.
- check_deck.mjs and check_links.py had the Nex folder hard-coded (read-only use; first check ran against the Nex deck); repointed.
- Gemini 3.8 Flash wording $0.0924; 17 slides corrected in apply_copy_edits.py (invented "eleven other models", umbrella "stays inverted",
  "8 working pages", grading items wrong).
- Fixed copies: fixed/escalator-take1-fixed.html, escalator-take2-fixed.html, cybertruck-rally-hud-fixed.html (#demo clock 0:20→0:00, score 5,000→6,233).
- User declined an `rm -rf slideshow/img/*` (the folder was empty); no deletes used afterward.

## Umbrella "does not come back" rule removed (user request)

- The user asked whether the umbrella prompt requires a torn-away umbrella to return when the wind drops. It does not (`frontend/challenge-defs/prompts/umbrella-in-high-wind.md`); scoring-guide check 1 is about the held canopy coming out of inversion.
- ERNIE deck (`[local path]`): removed "The umbrella does not come back when the wind drops." from the r-umbrella body (`slideshow/tools/apply_copy_edits.py`) and the "Stays lost when the wind drops" bullet from `data/vs-glm.json`; reran apply_copy_edits.py and build_deck.py --spec. 0 remaining hits in index.html, copy.json, slide_spec.json.
- Scoring guide check 1 in `code-probes.json` now says a lost umbrella staying gone until reset is a pass. DB copy of `details` not synced (create-challenges would rewrite every probe); grade-round reads the JSON.
- HOW_TO_GRADE_RESULTS.md: new bullet under "Grading consistently".
- Pending, user's call: six grades in `frontend/data/grading/umbrella-in-high-wind/grades.json` failed check 1 only on this rule (Kimi K3.1 Pro, GPT-6.1 Terra Pro, GPT-6.1 Sol Pro, DeepSeek V4.1 Flash, Muse Wonder, ERNIE 5.5 Flash; all "very good" with "one miss"). Not regraded.

## Umbrella regrade (user said yes)

- Checked each page's code for the part of check 1 that still applies, a held canopy coming out of inversion: Kimi K3.1 Pro below 7 m/s for 2.4 s; GPT-6.1 Terra Pro gust < 12 m/s; DeepSeek V4.1 Flash < 8 m/s; GPT-6.1 Sol Pro < 26 km/h for 2.2 s; ERNIE hysteresis 120 N up / 55 N down; Muse Wonder only via its Fix button (F) below 42 km/h, counted as a pass and noted in its row.
- Rewrote the six rows in `frontend/data/grading/umbrella-in-high-wind/grades.json` (gitignored; pre-edit copy in the session scratchpad). DB backed up to `[local path]`.
- `pnpm grade-apply umbrella-in-high-wind`: Kimi K3.1 Pro, Terra Pro, DeepSeek V4.1 Flash, Muse Wonder, Sol Pro 85 → 95; ERNIE 85 → 90 (tech excellent + look very good). Other 13 rows unchanged.
- ERNIE deck: reran build_deck_data.py and build_deck.py --spec. ERNIE coding mean 71.4 → 72.0 (live fields). build_deck.py kept a static "UMBRELLA: VERY GOOD" heading because the copy title no longer matched the placeholder; the builder now treats "NAME: <grade word>" as unchanged so the live grade span stays.

## Umbrella check 3: how the umbrella is held (user's rule)

- User: a person should shield themselves with the umbrella, tipped into the slanted rain at low wind as Opus 5.5's figure does, and lose it downwind only as the wind rises. Not in the prompt or scoring guide before; folded into check 3 (person compensates), user's choice over a sixth check.
- Scoring guide check 3 (`code-probes.json`) and HOW_TO_GRADE_RESULTS.md updated: tipped into the wind at low wind passes; an umbrella the wind only pushes downwind from vertical (passive) misses, as does one trailing downwind from the first breeze.
- Evidence: 02-wind-rising and 03-wind-35pct at 900 px per model (sheets in the session scratchpad, `umb_pairs/`), plus each page's angle code. Active tilt into the wind: Opus, Kimi K3.1 Pro (desired -0.04 - 0.24 effort), Muse Wonder (thetaDes -0.14 - 0.5 wf), Crouton max (-0.12 - 0.004 wind), GLM (wrists tilt it into the wind). Held offset: ERNIE (-0.10 rad, overpowered at ~6.6 m/s, 10 degrees downwind at 11 m/s; counted as a pass, borderline). Passive: Terra Pro, DeepSeek V4.1 Flash, Sol Pro (rests 0.06 rad downwind), Spark Open, Nemotron 3.5. From shots only: Ripple pass, Inkling miss, Nex miss, Terra near level (check 3 already a miss), Crouton default and Beam could not tell (canopy out of frame).
- Applied after DB backup `[local path]`: Terra Pro, DeepSeek, Sol Pro 95 → 85; Spark Open 85 → 70. Others unchanged in score, check 3 notes rewritten.
- ERNIE deck rebuilt: ERNIE still 72.0 coding mean; vs DeepSeek now 5-3; DeepSeek class mean 48.3, Spark 76.9.
