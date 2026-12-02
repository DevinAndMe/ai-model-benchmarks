# Escalator Reversal Disaster — Detailed Prompt (handoff)

Written 2026-11-19 in `[local path]`. Set this up following `frontend/challenge-defs/AUTHORING_CHALLENGES.md`.

## Purpose

We want to find out if the broken escalator simulations are happening because the models are failing or because the prompt is too vague. The original challenge (`escalator-reversal-disaster` in `code-probes.json`, `coding` benchmark, `prompts/escalator-reversal-disaster.md`) describes the scene and the rules, but leaves out all the physical specs. This version keeps the exact same task and house rules while spelling out the physics. We'll run it on models that already attempted the original so we can compare their before-and-after results directly.

## Proposed defs entry

* **Title:** `Escalator Reversal Disaster - Detailed Prompt`
* **Slug:** `escalator-reversal-disaster-detailed-prompt`
* **Defs file:** `code-probes.json`, right next to the original. Since this is a separate challenge, the original runs and version stay untouched.
* **`category`:** `simulation`
* **`visibility`:** `private` (default)
* **`defaultMaxTokens`:** `160000`. GLM-5.3 Flash burned 136,144 output tokens on the original (after returning 0 on its first take), Qwen4 Max used 58,089, and Haiku 5.5 used 40,148. Adding more detail to the prompt is only going to push token counts higher.
* **`reviewMaxTokens`:** `64000` (same as original)
* **`details`:** Copy the five points from the original and add a sixth: `"6. Compare against the same model's run of escalator-reversal-disaster. The task is unchanged; only the spec is new."`
* **Reasoning effort:** Leave unset (provider default) to match the original runs.

## Proposed lineup (batch, `batchApi: true`)

These models all have runs of the original in the gallery (`[local path]`):

| Model id | Original run | Verdict at 8 s (`tools/gallery_catalog.json`) |
| --- | --- | --- |
| `anthropic/claude-haiku-5.5` | 40,148 out | Rides fine; riders walk off the top and never respawn |
| `meta/muse-spark-1.3` | 15,379 out | Most riders already down |
| `qwen/qwen4-max` | 58,089 out | Some down; 8 fell before the reverse, group jammed on the top landing |
| `z-ai/glm-5.3-flash` | 136,144 out | Most down; graded mediocre (40) |

*(Note: Might also add `gpt-5.6-sol` in `batchApi: true` mode as a stronger baseline model.)*

## What the new prompt adds (and the bugs it targets)

| Added to the prompt | Failure seen in the 43 original pages |
| --- | --- |
| Real steps, 30° incline, exact step dimensions | Flint 1.0 and Space Bunny Alpha drew it flat; Pareto used a tilted slab; Nemotron 3 Ultra just put figures on a bare slope |
| Explicit profile side view | Inkling drew it head-on |
| Moving handrail that riders actually grip | Nobody modeled the handrail as something people hold onto |
| 160 lb, 5 ft 9 in, Earth gravity, world units in meters | Ragdolls flying into orbit (GPT-6 Luna Pro, Gemini 4 Carbon); Space Bunny treating pixels as meters |
| Riders walk off the top, exit screen, and respawn at the bottom | Haiku 5.5 never replaced riders; top-landing pileups (Gemini 4 Neon, Qwen4 Max, Mercury 3, Crouton Alpha) |
| 15 ft of floor at the bottom, 10 ft at the top | Pileups getting crushed right against the bottom comb plate |
| Solid bodies with no overlap | Figures clipping through each other; Muse Spark Open riders sinking through the belt |
| Only get up on solid ground with clear space | Most pages skipped recovery completely |
| Timestep clamp, first frame `dt = 0` | NaN explosions on frame one (Mistral Large 4, both ERNIE takes, Gemini 4 Hydrogen) |
| Riders stay upright before the button is pressed | GPT-5.6 Sol and GPT-6.1 Terra lying flat on the belt; Gemini 4 Neon and Qwen4 Max falling over before the reversal |

*Note on `dt`:* The timestep line is an engineering hint rather than a physical spec. You can drop it if you want to test purely on physical specs, though those four NaN pages will likely fail again.

---

## The prompt

Everything below the line goes into `prompts/escalator-reversal-disaster-detailed-prompt.md`.

---

Build a single HTML page showing a side-view escalator carrying 15 to 20 people that suddenly reverses at high speed. The chaos should come naturally from the physics simulation, not from hand-coded animations.

## The scene

* **Side profile view:** Look at the escalator from the side, as if you're standing on the adjacent escalator. The incline goes from bottom-left to top-right.
* **Real steps:** Do not draw a flat ramp or tilted conveyor belt. Build individual steps with flat treads and vertical risers that stay level as they travel. Use realistic proportions: a 30° incline, steps roughly 16 inches deep with an 8-inch rise, a 20-foot vertical rise between floors, and two or three flat steps at each end where they enter and exit the comb plates. Normal speed is about 100 feet per minute (0.5 m/s) along the incline.
* **Moving handrail:** Add a handrail at roughly hip height moving at the exact same speed and direction as the steps (including in reverse). Riders should hold it with one hand, losing their grip if the forces get too high.
* **Landings:** Include at least 15 feet of level floor before the bottom comb plate and 10 feet after the top one.
* **Traffic loop:** People enter from the left at a normal walking pace, step onto the escalator, and ride up. At the top, they step off and walk off-screen to the right. Anyone who exits respawns on the left to keep 15 to 20 people in the scene at all times. Space them out to roughly one person every second step—never put two people on the same step.
* **Stable ride:** Standing on a steady escalator isn't hard. Everyone must stay upright and balanced until the reverse button is pressed.

## The people

* **Realistic scale and mass:** Model each person at roughly 5 ft 9 in tall and 160 lb (73 kg), distributing that weight realistically across the head, torso, arms, and legs.
* **Real gravity only:** Use Earth gravity (32 ft/s² or 9.8 m/s²). Do not add fake upward lift, sky-hooks, or invisible forces pinning hips in place.
* **Metric simulation:** Run all physics math in meters, kilograms, and seconds, converting to pixels only when rendering.
* **Active balance:** Standing people stay upright by shifting their feet and leaning. They only lose balance when their center of mass moves past what their feet can recover.
* **Solid collisions:** Bodies cannot overlap or pass through steps, floors, handrails, or other people. Falling bodies must collide with the environment and each other, coming to rest naturally.
* **Ragdoll and recovery:** Once someone falls, they go limp as a ragdoll. If they land on the moving steps, the escalator carries them down. Once they end up on stationary ground (the floor, not the steps) and have enough room, they should try to stand back up.
* **Dynamic obstacles:** Anyone lying on the floor acts as a physical obstacle. People walking up behind them must stop or step around them rather than walking straight through.

## The reversal

* **Toggle control:** Give me a button to throw the escalator into reverse, and press again to return it to normal.
* **Sudden jolt:** Reversing should accelerate the steps (and handrail) from 100 ft/min upward to roughly 300 ft/min downward in about half a second—violent enough to knock riders off their feet.
* **Emergent pileup:** Let the simulation handle the aftermath. People should stumble, collide, slide, and pile up on top of each other, with fallen riders blocking the people coming down behind them.
* **No scripted events:** Do not use keyframed falls, timed triggers, or pre-planned pileups. Every person must follow the exact same physical rules. If you have to special-case any behavior, document it in your notes.
* **Visuals:** The art style is up to you. Simple stick figures are completely fine as long as their movement reads clearly.

## Simulation loop

* Run the physics on a fixed timestep (e.g., `1/120 s` with multiple substeps per frame). Clamp large frame deltas, and treat the first animation frame as `dt = 0` so nothing divides by zero on startup.

## House rules

* **Single file:** Put everything inline in one HTML file. No CDNs, external stylesheets, web fonts, external scripts, or external images (`data:` URIs are fine).
* **Zero dependencies:** Write your own physics and rendering from scratch—no external libraries or physics engines.
* **Offline:** No network requests at runtime.
* **No storage APIs:** Do not use `localStorage`, `sessionStorage`, cookies, or `indexedDB` (the frame is sandboxed and they will throw errors).
* **Output format:** Return the code as a single fenced `html` block.

## Answer in exactly these sections

### The model

One paragraph before the code explaining how a person is modeled, what makes them lose their balance, and how collisions between overlapping bodies are resolved.

### The page

The single fenced `html` block.

### What it actually does

Now that you've built it, describe what actually happens when the button is pressed. Call out anything you had to special-case or nudge, and be honest about what still looks broken or janky—I'm going to hit the button and watch it myself.