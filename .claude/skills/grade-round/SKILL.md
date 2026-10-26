---
name: grade-round
description: Grade single-page coding answers (simulations, games, animations) from screenshots and measurements instead of by hand. Use when asked to grade, score or rate coding runs or a coding round, e.g. "grade the umbrella round for Opus and Kimi".
---

# Grade a coding round from evidence

The grading happens in this Claude Code session, on the subscription. Do not
send pages or screenshots to an OpenRouter judge for this: OpenRouter credits
are for challenge runs only.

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
    "notes": "One line per scoring-guide check: number, pass/miss, the evidence (screenshot file, motion value, quoted on-screen text)."
  }
]
```

Labels map to the app's scale (`frontend/src/lib/scoring.ts`): excellent 95,
very good 85, good 70, mediocre 50, bad 30, very bad 10. Notes follow the user's
prose rules: facts and numbers, no significance signaling.

Show the user the grades table (model, label, one-line reason) before applying.

## 4. Apply

```sh
pnpm grade-apply <challenge-slug> --dry-run
pnpm grade-apply <challenge-slug>
```

Notes are stored with the prefix `[Auto-graded by Claude Code from screenshots]`.
A run with a hand grade is never replaced without `--overwrite`; an earlier
automated grade is replaced.
