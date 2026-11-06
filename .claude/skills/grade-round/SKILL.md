---
name: grade-round
description: Grade single-page coding answers (simulations, games, animations) from screenshots and measurements instead of by hand. Use when asked to grade, score or rate coding runs or a coding round, e.g. "grade the umbrella round for Opus and Kimi".
---

# Grade a coding round from evidence

The grading happens in this Claude Code session, on the subscription. Do not
send pages or screenshots to an OpenRouter judge for this: OpenRouter credits
are for challenge runs only.

Read `HOW_TO_GRADE_RESULTS.md` at the repo root first: measurement traps, how to
keep grades consistent across rounds, cost estimates, and tooling problems on this machine.

## 1. Capture

From `frontend/`:

```sh
pnpm grade-capture <challenge-slug> --models <model-a>,<model-b>
# or every model in one Arena round:
pnpm grade-capture <challenge-slug> --session <arenaSessionId>
```

This drives each page in headless Chrome through the challenge's probe
(`frontend/scripts/gradeProbes.ts`) and writes `frontend/data/grading/<slug>/`:

- `sheet.png`: one row per model, its first 10 screenshots
- `<model>/page.html`, `<model>/answer.md` (the answer with the page cut out)
- `<model>/NN-<scenario>-<label>.png`
- `<model>/evidence.json`: `bytes` (exact UTF-8 size of the page), `consoleErrors`,
  and per scenario: `fps` (requestAnimationFrame rate 1 s after load; ~60 is normal),
  `inventory` (canvases, buttons, sliders), `log` (which controls the probe found
  and pressed, and which it did not), `motion` (mean pixel difference between two
  frames, 0–255; under ~0.3 means nothing moved), `text` (on-screen text), and
  each shot's `spread` (luminance spread; under ~3 means a blank frame)

A challenge without an entry in `gradeProbes.ts` gets a generic probe (load, watch,
press start, push sliders to max). Add an entry when a challenge's scoring guide
asks for a specific action; it is a few lines.

## 2. Read, per model

1. The challenge's scoring guide: the `details` field of its entry in
   `frontend/challenge-defs/*.json`. Grade against those numbered checks.
2. `sheet.png`, then the individual screenshots for anything the sheet is too
   small to settle.
3. `evidence.json`. A probe log line like `no control matching /revers/` means the
   probe could not find the control; open `page.html` to find out whether the
   control is missing or just named differently before counting it against the model.
4. `answer.md`: the model's own prediction and confession sections. Compare them
   against the screenshots and the on-screen numbers. Claims the page does not
   back up count against the model; a flaw the model named itself counts less
   than the same flaw left unnamed.
5. `page.html` where a check needs the code (a scripted timeline, a
   `Math.random()` wobble, a hardcoded threshold).

Do not grade on the screenshot's prettiness alone. Every check in the scoring
guide gets a pass, a miss, or "could not tell from the evidence".

## 3. Write grades

Write `frontend/data/grading/<slug>/grades.json`:

```json
[
  {
    "runId": "<from evidence.json>",
    "model": "<model id>",
    "label": "excellent | very good | good | mediocre | bad | very bad",
    "notes": "Why <label>: <the deciding findings>
1 ✓ <evidence>
2 ✗ <evidence>
3 ? <evidence>"
  }
]
```

Notes format, which the Arena's grade window parses (click the score pill):

- First line `Why <label>: …` names the findings that set the label and, for
  anything below excellent, what kept it from the next label up. Someone who
  watched the page run and thought it looked fine must be able to see from
  this line alone why it did not get more.
- Then one line per scoring-guide check: number, then `✓` pass, `✗` miss or
  `?` could not tell, then the evidence (screenshot file, motion value, quoted
  on-screen text). The numbers must match the guide's numbering.

Labels map to the app's scale (`frontend/src/lib/scoring.ts`): excellent 95,
very good 85, good 70, mediocre 50, bad 30, very bad 10. Pick the label by this
rule, and say in the Why line which branch applied. The core check is the
behavior the challenge is named for (the slinky's bottom hanging still, the
umbrella inverting, the stadium emptying).

| Label | Checks |
|---|---|
| excellent | every check passes |
| very good | core passes; one other check misses |
| good | core passes; two other checks miss, or the core passes only in part (wrong onset, wrong size of effect) |
| mediocre | core misses while the page still runs, or core passes with three or more other misses |
| bad | core misses and the page also fails another way (jams, freezes, never posts its result, numbers contradict the screen) |
| very bad | blank, throws on load, or nothing moves |

A wrong prediction in the answer's report section is an "other" miss, not a
core miss, unless the guide makes the prediction the core (the hose, tablecloth
and stadium guides do: their check 1 loads the page at the model's own
predicted values).

- A check the probe could not test (`?`) counts neither way; excellent needs
  every check the evidence could settle to pass.
- A defect a viewer sees at once counts as an other miss even when no check
  names it: figures a few pixels tall, the page cut off below the fold, a body
  passing through another.
- A claim in the answer that the page contradicts (a meter reading 900/min
  where the answer says 90, "never overlaps" over visible overlap) counts as
  the page failing another way.

Notes follow the user's prose rules: facts and numbers, no significance
signaling.

Show the user the grades table (model, label, one-line reason) before applying.

## 4. Apply

```sh
pnpm grade-apply <challenge-slug> --dry-run
pnpm grade-apply <challenge-slug>
```

Notes are stored with the prefix `[Auto-graded by Claude Code from screenshots]`.
A run with a hand grade is never replaced without `--overwrite`; an earlier
automated grade is replaced.
