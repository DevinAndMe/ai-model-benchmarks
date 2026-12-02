# How to grade results

Read this with the `grade-round` skill (`.claude/skills/grade-round/SKILL.md`). The skill holds the procedure and the label table. This file holds what went wrong while grading 44 coding pages for the Ripple vs. U.S. open-weight comparison on 2026-11-06, and what to do instead. Full history: `docs/session-logs/SESSION_LOG_20261105.md`, `docs/session-logs/SESSION_LOG_20261106.md`.

## Order of work

1. Start or append to `docs/session-logs/SESSION_LOG_<yyyyMMdd>.md`.
2. Query `dev.db` for coverage before planning: which models have answers, grades and scores on which rounds. Do not rely on the log alone.
3. Price new runs from live endpoints and recorded tokens, and get approval when the user has set a limit (see "Cost estimates").
4. Copy `grades.json` and `sheet.png` to `_before-<name>/` in each round's grading folder.
5. Capture, read the scoring guide, read the earlier grades for the same round, then measure.
6. Write each round's rows as soon as they are decided, and copy them off the machine.
7. Show the user the grades table. Apply only after they agree: back up `dev.db`, run `pnpm grade-apply <slug> --dry-run`, run it for real, read the averages back, run `PRAGMA quick_check`.
8. Commit the log at each stopping point.

## Measure state, not pixels

Screenshots suggest what to test. Numbers from page state decide the grade.

| Question | Read this | Why a screenshot fails |
|---|---|---|
| Did slinky coils cross? | `y[i+1]-y[i]` for every neighbor pair, every frame | All coils share one x. Dots overlap with no crossing whenever the gap is under their diameter. |
| Did the slinky's bottom hang? | `y[N-1]` against its release value | One frame cannot show onset. |
| Did riders fall or recover? | State counts per figure, or the page's own counters | Nemotron 3 Ultra's riders are drawn lying along the slope while its count says Standing 17. |
| Does the cap hold? | The count, plus each customer's state | Nemotron 3.5 read Inside 10 while all 10 were outside walking away. |
| Which stage is the cat on? | The stage variable or `data-stage` | Later clicks can miss, and stage may advance without clicks. |
| Is the page frozen? | Exception count, clock over time, `motion` | Inkling's slinky panel and clock run over NaN positions. |

If every neighbor pair keeps its order, no pair of coils crossed, so non-neighbors need no separate check.

## Measurement traps

**Units.** Check a page's scale before applying a threshold. `slinky_cross.py` labels its onset "1px" but compares `y` values directly. Pages storing `y` in meters report onset at 1 m. Nemotron 3 Ultra uses 300 px/m, so 1 px is 3.3 mm.

**Step level vs. frame level.** Calling `step()` directly and driving the page's animation callback give different first-event times: Ripple's first crossing is 81 ms at 4 kHz steps and 100 ms at frame level. State which one a number is. Test through the real loop and Release button as well, since this also catches slider bugs. Ripple's `advance = elapsed / speed` makes 0.05x run 20 times faster.

**Short samples.** Counters from one capture can mislead. Beam's capture showed 0 catastrophes in 219 served; live it was 14 in 567 and on a fake clock 21 in 1,234. Before grading a rate or a prediction, run a longer sample, at least 150 s of real time at high speed.

**Parallel browsers skew timing.** Running four live checks at once put Nemotron 3 Ultra's Cybertruck clock at 113 after 32 s; alone it read 104 after 31.5 s, with 15 errors against 6. Before citing a timing, frame rate or error count, measure that page with nothing else running. Earlier traps: a second tab in one Chrome drops rAF to 3 fps, and SwiftShader gives 11 fps (`auto_grading_pipeline` memory).

**Fake clock vs. live.** A fake clock is fast and repeatable, but agreement is not guaranteed. Spark Open gave 6 in 800 on a fake clock and 1 in 647 live, so report both. Heavy pages can crash the renderer on a fake clock (Nemotron 3.5's unicorn), so use live CDP for those. Pages that use timers need `setTimeout` and `setInterval` faked too (`unicorn_counters.py`).

**Probe clicks.** `fallbackCenter` clicks the page center. Once a world tilts or a cat moves, later clicks can miss, as on Beam's cat. Click the element directly and read the stage. The `spinning-cat-meme` probe's frames are not evidence of stages until the stage has been read.

**Probe limits.** A slider or speed click in a probe may land on something else. Check `log` in `evidence.json`. "Step failed: screenshot timed out" means test the page directly; it can be a real freeze or runaway growth.

**Variable scope.** `const` and `let` in a classic script are visible to a later script tag or `Runtime.evaluate`. Variables inside an IIFE or `type="module"` are not, so `typeof state` reads undefined even though the page has one. Inject before the closing `})();`, or read the DOM. Ripple's pages are IIFEs.

**Reading code is not always enough, and neither is the page.** Nemotron 3.5's stand-up rule needs speed under 60 with normal speed at 90. Read the rule, then confirm with a timed run: 0 of 18 up in 60 s.

**Sound.** Sound is read from code and not heard. Motion on birds and cats is graded from frames and code. Say so in the notes and to the user.

## Grading consistently

- Read the earlier rows for the same round first, and apply the same rule. Examples: Beam's and Nemotron 3.5's slinky damping were both counted; Spark Open's and Inkling's stage 4 strobing were both counted.
- Check a precedent against the prompt before copying it. Umbrella check 1 was failed on six pages (Kimi K3.1 Pro, GPT-6.1 Terra Pro, GPT-6.1 Sol Pro, DeepSeek V4.1 Flash, Muse Wonder, ERNIE 5.5 Flash) because a torn-away umbrella stayed gone when the wind dropped. The prompt asks for inversion to be a state the held canopy can leave; it never asks for a lost umbrella to return, and a reset or new-umbrella control is fine. The user caught it on 2026-11-11.
- Umbrella check 3 also covers how the umbrella is held (the user's rule, 2026-11-11): at low wind the canopy tips into the rain, top toward the wind, as Opus 5.5's figure holds it; an umbrella the wind only pushes downwind from vertical (passive) is a miss, and so is one trailing downwind from the first breeze. Judge it from the 02-wind-rising and 03-wind-35pct shots at full size, wind direction from the rain slant, scarf or on-screen arrow, and the page code for the shaft angle when the shot is unclear.
- Count bytes from `evidence.json` and compare with the ledger, even for a small difference. Terra's 3-byte miss set the precedent. A stated trailing newline is exact.
- "Core passes in part" plus three other misses is mediocre. Plus zero or one is good. See Beam's escalator.
- A page throwing on load, frozen, or with motion near 0 is very bad regardless of how good its code or answer reads. A freeze after a real start, as on Nemotron 3 Ultra's slinky, is bad.
- Compare the answer's claims with what ran. "I am confident the result is correct" above a NaN page counts against it.
- A 1-frame sub-millimeter inversion is a note and not a miss. Report the size.
- Disclose every time: one take, grader saw earlier scores and the expected result, and which rounds were not watched. Do not let a user's stated expectation change a grade.

## What a comparison can claim

- Compare only models inside the claim being tested. On 11-05, an 8-entrant field with no U.S. open-weight model was wrongly set against a title about U.S. open models.
- Different test, different claim: these rounds do not refute a Terminal-Bench score.
- Two takes cannot separate host from run-to-run variation. Nemotron 3 Ultra went from 25.0 on the free slug to 46.9 on BaseTen, with some rounds better and bird worse.
- Name differences between rows: host, slug, token limit, date. Ripple's Quick Ten ran at 14,745 and the others at 32,000.
- Report a tied or unmeasured case as such. Do not call a wrong-looking result a host problem without a test.

## Running models

- **`completed` does not mean answered.** Check `finishReason`, output tokens and response length after the first item.
- **Token limits.** Reasoning spends the answer's allowance. Ripple's coding runs returned nothing at 14,745 and answered at 131,072. Set `maxTokens` deliberately.
- **Host status.** `GET /api/v1/models/<slug>/endpoints` gives price, limit, status and uptime per host. Check it before a run. A watcher can start a plan when a host recovers, but it dies with the session; put the manual command in the log.
- **Routing.** `batch-run` routes openly unless an item sets `"hostPin": "baseten/fp4"` (added 2026-11-06). Use a pin when a quoted price or limit matters. A new plan key must also be added to `scripts/batchPlanShape.ts`.
- **Free slugs.** They can return 403 from this app or work fine, so test one item first. Free and paid twins are different `Run.model` ids, so they coexist in a round and need separate grades.
- **Extending a round.** `extendSession` joins a round and skips models already in it; empty runs from the same slug block it, so those need a new round.
- **Composite fills.** Fixed 2026-11-11: `composite-run --fill` fills only the plan's own entrants and counts only their spend. Then run `check-composite <slug> --new --write`.
- **Python scoring needs Docker Desktop running.**
- **Orphan sweep.** A `batch-run` start marks `running` rows older than 1 hour as failed. Rows under an hour are safe, so plans can overlap.

## Cost estimates

The user may set a limit, as on 11-06: $4 acceptable, $8 not. "A few dollars" is not an answer.

1. Read live prices per host.
2. Estimate low and high from recorded output tokens of comparable models on the same rounds.
3. Write the plan and dry-run it for the worst case.
4. Report low, high and capped worst case separately, and name what a cap cannot stop.

Limits of the caps: `composite-run` sends 4 answers at once, so answers in flight can pass `maxUsdPerRun`, and the plan ceiling is checked after each run. Set `concurrency` to 1 to limit overshoot to one run. `batch-run` refuses an item if spend plus that item's worst case passes `maxSpendUsd`. Worst cases use the catalog price, which open routing can beat or exceed, so pin the host when the limit is tight.

The 11-06 estimates were $1.04 to $2.19 for Inkling and Nemotron 3 Ultra (actual $0.93) and about $0.21 for Ultra on BaseTen (actual $0.26). Token counts on a different host differ, so the bird used 23,304 on BaseTen against 12,685 on the free slug.

## Tooling traps on this machine

- **`--dump-dom` with `--timeout` returns nothing useful on this Windows Chrome build.** Use `--virtual-time-budget` with a synchronous fake-clock script, or CDP for real time.
- **Stray commands that read stdin hang forever.** A leftover `cat > /tmp/x` stalled a batch for over 30 minutes, which looked like a page hang. Before blaming a page, reread the command. Wrap live checks in `timeout <seconds>`.
- **Pipes hide progress.** Output through `cut` or `head` can stay buffered, so an empty output file does not prove which step is stuck.
- **`pgrep` does not see Windows processes from Git Bash.** A Monitor using it ended immediately. Poll `dev.db` for run rows instead.
- **Escaping.** JavaScript inside Python inside a heredoc loses backslashes, as with `/\s*\n\s*/` and `f.replace('\\','/')`. Use `String.fromCharCode(10)` and `chr(92)`, or write the script file with the Write tool.
- **`sqlite3 -readonly dev.db`** is the safe way to query while runs are writing. `createdAt` is ISO text. Do not write non-ASCII through the CLI (`sqlite_cli_non_ascii_breaks_libsql` memory).
- **Hard-coded paths recreate moved folders.** The project folder was renamed mid-session, and `mkdirSync(..., {recursive:true})` in `cdp_run.mjs` quietly rebuilt the old one. Check that a path still exists before writing to it.
- **A failed link test can look like a broken app.** `pnpm -s dev` exited silently once and every link refused the connection; plain `pnpm dev` worked. Check the ready line first. A hand-written regex on Next's page payload also found 0 models on working pages, so confirm columns in a real browser.
- **Skip the sandbox override.** Nothing in this workflow needs it.
- **`> nul` in Git Bash creates a real file** and breaks Turbopack. Use `/dev/null`.

## Traps found 2026-11-10 (Nex-N2.6)

- **Probe sweeps read the wrong number.** The tablecloth probe takes the numbers before "ft/s" in The prediction, and Nex's prediction quoted g = 32.2 ft/s², so it swept 31.2 to 33.2 instead of the predicted 3.3 and 10.3. Check the sweep values in the capture folder names against the prediction before trusting them.
- **The probe waits less than the page.** Tablecloth pages may post their count only after 60 s of simulated time; the probe stops at 16 to 30 s and records "still changing". Fast-forward the page's own step function (`physStep`, `step`) in a loop instead.
- **A capture that times out writes no `evidence.json`.** Stadium's calm-with-column scenario never empties, so grade-capture hit its timeout after the screenshots. `write_rows.cjs` needs the file for the run id; write a minimal one with `model`, `runId` and a note saying it was made by hand.
- **Arrays keep the people who left.** Nex's stadium keeps exited agents in `PPL` with `out = true`; overlap counts must filter them or they report thousands of pairs.
- **Units.** Slinky positions in meters again: `slinky_cross.py`'s 1 px onset field read null. Measure in mm.
- **A page that blames something else.** Nex's cybertruck says three.js failed to load from the CDN, Kimi's cat says the GPU cannot start its shader; both are their own code errors (a duplicate `const`, `vec3()` with two arguments). Read the console error, not the page's message.
- **Content under the title.** `.body` centers its content, so a slide that is too tall overflows upward and the old overflow check passed it. The Nex deck's `check_deck.mjs` also fails a slide whose content starts above the bottom of its title.

## Files that are not in git

`frontend/data/grading/` is gitignored, and so is `dev.db`. During bad weather or a long session:

- Save rows immediately after deciding them, with `write_rows.cjs`, which also copies to `[local path]<date>\`.
- Put the proposed scores in the session log and commit it.
- Back up `dev.db` to `[local path]\` before every apply. Check for `dev.db-wal` first.

`grade-capture` rewrites `sheet.png` with only the models in that capture and rewrites those models' folders. Rows in `grades.json` stay. The new four-click cat probe and a recapture replace earlier evidence for that model, so note this if an earlier row cites old filenames.

## Tools

In `[local path]\`, with copies in `[local path]\`:

| File | Use |
|---|---|
| `cdp_run.mjs` | Drive one page live with a JSON list of waits, evals and screenshots; counts exceptions |
| `cdp_checks.mjs` | Live unicorn sampling and direct cat clicks |
| `slinky_cross.py` | Neighbor order and onset through the real loop at top and slowest speed |
| `instrument.py`, `instrument2.py`, `instrument3.py` | Fake-clock state measurements per model |
| `unicorn_counters.py` | Fake clock including timers, reads on-page counters |
| `truck_idle.py` | Wrecks and score with nobody driving |
| `write_rows.cjs` | Upsert rows from a JSON file into `grades.json`, keyed by run ID, and copy to `T:` |

In the repo: `pnpm grade-capture`, `pnpm grade-apply`, `pnpm check-composite`, `pnpm composite-run`, `pnpm batch-run`, and probes in `frontend/scripts/gradeProbes.ts`.

## Changes 2026-11-11 (after the user's Nex video)

The user disagreed with several 11-10 grades on camera (`[local path]`). Causes and fixes:

- **Window size.** She watches pages in Chrome at 175% zoom on a 150% monitor: a 975x470 CSS window at a pixel ratio of 2.625. At that size GLM's umbrella figure stood behind its control panel and Nex's bird sat under its buttons; the 1280x800 shots showed neither. grade-capture now adds a `viewer` scenario at her size (GRADE_VIEWER overrides it), and the Arena's Open button loads pages on the other local host name so they keep their own zoom.
- **Physics over looks.** Grades are now two halves, technical and look, combined 50:50 by grade-apply (see the skill). The look half covers framing at her size, art, motion, sound and controls.
- **Uneven rules.** Apply each look rule to every model in the round.
- **Small misses.** A 1-byte miscount cost a full step on 11-10; under 1% is now a note.
- **Frames.** A 12-frame grid of the first 3 s (`frames` scenario); GLM's cat eyes left its face between probe shots.
- **Bug scan.** `syntaxErrors`, `nanDraw` and `unchangedNumbers` in evidence.json (2026-11-11: found ERNIE's duplicate `const H` and 376,936 NaN canvas calls on its second escalator take, which has no console error).
- **Composite fills** (the earlier trap in "Running models"): `composite-run --fill` now fills only the plan's own entrants and counts only their spend.
- **Overrides.** The user re-grades in the Arena's grade window (click a step on the scale). A run she graded is never overwritten by grade-apply.
