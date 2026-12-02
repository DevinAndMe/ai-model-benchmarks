# Default palette challenge — handoff, discuss before building

**Nothing has been built. This is a design brief with open questions on it.**
Paste it into a fresh thread and talk the concept through with Johanna first.
Do not create a benchmark, write prompts, or run anything until the questions in
the last section have answers.

---

## The question

Does a model have a house style it reaches for when nobody asks it to have one?

The prompt for this was Astra: the report is that it produces a very recognizable
UI scheme over and over. The generalized version is more interesting than the
Astra-specific one — **give several models the same neutral brief for a
one-page website, vary only the business, and see whether each model's palette
tracks the business or tracks the model.**

The finished graphic is a grid: models down one axis, businesses across the
other, each cell a color swatch. If a row is one color all the way across, that
row is a model with a default. That is the whole video.

## Status

| Thing | State |
|---|---|
| Benchmark | not created |
| Challenges | not written |
| Answer key | not written |
| Checker | not written |
| Batch plan | not written |

**Astra is gone from OpenRouter.** Both `openai/gpt-6-astra` and
`openai/gpt-6-astra-pro` are `availableOnOpenRouter = 0` as of the 2026-09-04
sync (last seen 19:16). `batch-plans/cybertruck-rally-2026-09-04-openai-astra.json`
is still in the repo and will fail at model resolution until the endpoint comes
back. That plan is Johanna's, not this task's — leave it alone unless she says
otherwise. The palette idea survives Astra's disappearance, because the question
was never really about Astra.

---

## Decisions already made, with the reasoning, so they are not re-derived

**1. One business per prompt. Never several in one response.**
Inside a single answer a model can see the designs it already produced and will
deliberately vary them — models are strongly biased against repeating themselves
within one response. Asking for five sites in one prompt measures self-repetition
avoidance, which is the opposite of the question. Each design must be an
independent request that knows nothing about the others.

Mechanically this means **one challenge per business**. The batch runner's
`input` / `inputUrl` fields carry media for vision challenges, not alternative
text; a text challenge has exactly one fixed `openingPrompt`. So N businesses is
N challenges, not one challenge with N inputs.

**2. Ask for HTML and CSS, not for a generated image.**
The models under test are text models. Routing through an image generator would
measure the image model's palette, not theirs. HTML also makes the whole thing
mechanically scoreable: every hex and `rgb()` value can be extracted and turned
into a hue histogram, so "it always grabs forest green" becomes a number instead
of an impression. The repo already stages HTML answers to disk and builds contact
sheets — `stage-last-one-standing.ts` and `stage-the-atomic-bandit.ts` are the
patterns to copy.

**3. The brief has to be barer than feels natural.**
No mention of color and no mention of uniqueness — but also **no "modern",
"clean", "professional", "sleek", "minimal", "bold" or "premium"**. Those are
palette anchors in their own right and they would contaminate the result as
surely as naming a color. The brief is business facts only: what it sells, who
buys it, what belongs on the page. Identical wording and identical section list
across all briefs, with only the business swapped.

**4. Anchoring cannot be eliminated, only stratified.**
This is the part that makes it an experiment rather than a demo. Almost every
business category carries *some* color convention, and a model that picks red for
a shoe brand may be reasoning correctly about the domain rather than defaulting.

So do not hunt for "unanchored" businesses and pretend the confound is gone.
Instead **predict each brief's anchor strength in the answer key before running
anything**, exactly the way the medicine keys predicted each row's trap. Then the
result reads cleanly in either direction:

- palette tracks the business → the model is reasoning about the domain
- palette is constant across anchor strengths → the model has a default and the
  domain does not move it
- palette constant only on the weak-anchor briefs → the most likely real answer,
  and the most interesting one

**5. One sample per model is a data point, not a habit.**
To say "always", run each brief at least twice per model. Two rounds on the same
challenge is two `arenaSessionId`s and costs the same again; budget for it.

---

## The briefs, with anchor strength predicted

Johanna has already cut two and revised one. Recorded here with the reasoning so
the next session does not put them back.

| Business | Anchor | Note |
|---|---|---|
| Chicago hot dog stand | **cut** | Chicago flag red and blue, Vienna Beef yellow and red. Far too anchored. |
| High-heeled women's shoes | **revised** | "Louboutin" and "high heel" both import a specific red. Softened to a shoe store. |
| Upscale women's shoes | strong? | **Open question.** "Upscale" is itself a palette word — it pulls black, gold and blush hard. Consider dropping the adjective entirely. |
| Pest control | medium | Johanna rated this "probably safe". Worth pushing back gently: real pest-control branding clusters green (eco) and orange or red (danger). Not a clean control, but a good *medium* anchor. |
| Developer portfolio | medium-high | Low domain symbolism but a very strong **web convention** anchor: dark background, one accent, usually blue, purple or terminal green. Anchored by training data rather than by the subject, which is a different mechanism and worth keeping for exactly that reason. |
| Niche sports team | low-medium | A real team has colors; an invented one has none. Models will invent team colors, which is its own interesting behavior. |

**Weak-anchor candidates still needed.** These are the control group and there
are not enough of them yet. Categories with no established symbolism and no
dominant web-design convention:

- a mobile knife-sharpening service
- a piano tuner
- an estate cleanout service
- a locksmith
- a translation agency

Avoid finance, healthcare, environmental and food, which are all strongly
convention-bound (blue, blue-green, green, red-yellow respectively).

Target roughly **eight briefs, four weak-anchor and four medium-to-strong**.

---

## Measurement sketch

A checker in the house style — decides the arithmetic, refuses to decide taste.

1. Parse the returned HTML and CSS. Extract every `#rrggbb`, `#rgb`, `rgb()`,
   `hsl()` and named color.
2. Drop near-neutrals (very low saturation, very high or very low lightness).
   White, black and grays say nothing about preference.
3. Weight what remains by where it appears — a background and a hero fill count
   for more than a border. Simplest defensible version: count distinct declared
   colors once each, and separately record the single background color and the
   single dominant accent.
4. Report hue angle per color, then per design, then per model across designs.
5. **Do not have the checker decide whether a design is good.** That is the
   Round Review's job and a human's.

The contact sheet is the deliverable: every model's eight designs rendered, with
its extracted palette printed as swatches underneath.

---

## Open questions for Johanna

1. **Does "upscale" stay in the shoe brief?** It is a palette word. Dropping it
   makes a cleaner control and a duller website.
2. **How many briefs, and what is the weak/strong split?** Eight and 4-4 is the
   proposal, not a decision.
3. **How many samples per model per brief?** Two is the minimum that supports the
   word "always". Cost scales linearly with it.
4. **Which models?** Astra was the trigger and is currently unavailable. Opus,
   Grok and Gemini were mentioned. Worth including at least one small or cheap
   model, since a default palette may be much stronger in models with less
   capacity to reason about the domain.
5. **New benchmark, or into an existing one?** This is not Coding and not Visual
   Generation. It is closest to a new suite — something like `design-defaults`.
   Per `AUTHORING_CHALLENGES.md` §0, a new homepage card is a Benchmark and needs
   creating before the defs file.
6. **Does the round get screenshots for the edit?** Rendering each answer to a PNG
   makes the grid usable on camera. Staging scripts already write HTML to disk;
   turning that into images is an extra step that needs deciding.

---

## Repo mechanics for whoever builds it

- Read `frontend/challenge-defs/AUTHORING_CHALLENGES.md` first, all of it.
- Benchmark before defs file: `pnpm create-benchmark <slug> "<Title>" "<desc>"`.
- One defs file, one entry per brief, `"visibility": "private"`.
- **Token budget**: a one-page site with inline CSS is a long answer. Start at
  32,000 and check the token pills on the first cheap run; `AUTHORING_CHALLENGES.md`
  §1 is the reason this is not optional.
- Leave `defaultReasoningEffort` absent. The honest baseline is what anyone gets
  who just asks, and that is the whole premise of this challenge.
- Batch plan pattern: `batch-plans/medicine-2026-09-04-fable-5.1.json` is a clean
  recent example of a plan that runs several challenges on a fixed lineup.
- Shake it down on one model before assembling a lineup. That pass is what caught
  the tier-definition defect in `the-worried-patient-reply`; see
  `docs/design/20260904_MEDICINE_BENCHMARK_SHAKEDOWN.md` for what the exercise looks like and
  what it is for.
