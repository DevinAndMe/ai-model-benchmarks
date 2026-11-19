# Escalator Reversal Disaster — Detailed Prompt (handoff)

Written 2026-11-19 in `[local path]`. Pick this up here and
set it up per `frontend/challenge-defs/AUTHORING_CHALLENGES.md`.

## Purpose

Test whether the bad escalator pages come from the models or from the prompt.
The original challenge `escalator-reversal-disaster` (in `code-probes.json`, benchmark
`coding`, prompt `prompts/escalator-reversal-disaster.md`) gives the scene and the rules
but no physical spec. This version keeps the same task and house rules and adds the spec.
Run it on models that already have a run of the original, so each model has a
before and after.

## Proposed defs entry

- Title: `Escalator Reversal Disaster - Detailed Prompt`
- Slug: `escalator-reversal-disaster-detailed-prompt`
- Defs file: `code-probes.json`, next to the original. It is a separate challenge, so
  the original's runs and version stay as they are.
- `category`: `simulation`
- `visibility`: `private` (from defaults)
- `defaultMaxTokens`: 160000. GLM-5.3 Flash used 136,144 output tokens on the original
  (its first take returned 0); Qwen4 Max used 58,089; Haiku 5.5 used 40,148. The
  longer prompt asks for more, not less.
- `reviewMaxTokens`: 64000, same as the original.
- `details`: copy the original's five points, plus one: "6. Compare against the same
  model's run of `escalator-reversal-disaster`. The task is unchanged; only the spec
  is new."
- Reasoning effort: leave unset (provider default), as the original runs were.

## Proposed lineup (batch, `batchApi: true`)

All five have a run of the original in the gallery
(`[local path]`):

| Model id | Original run | Verdict at 8 s (`tools/gallery_catalog.json`) |
|---|---|---|
| `anthropic/claude-haiku-5.5` | 40,148 out | rides; riders leave at the top and are not replaced |
| `meta/muse-spark-1.3` | 15,379 out | most down |
| `qwen/qwen4-max` | 58,089 out | some down; 8 down before reverse, group stuck on the top landing |
| `z-ai/glm-5.3-flash` | 136,144 out | most down; graded mediocre (40) |

Maybe add gpt-5.6 sol in batchApi: true mode as a more capable model to add to the lineup. 



## What the new prompt adds, and which observed failure each line targets

| Added to the prompt | Failure seen in the 43 original pages |
|---|---|
| Real steps, 30° incline, step size given | Flint 1.0 and Space Bunny Alpha flat; Pareto a tilted slab; Nemotron 3 Ultra figures on a slope |
| Side view stated as profile view | Inkling drew it head-on |
| Handrail moving with the steps, hands on it | no page modeled a handrail as something to hold |
| 160 lb, 5 ft 9 in, Earth gravity, world units in meters | ragdolls flying (GPT-6 Luna Pro, Gemini 4 Carbon); Space Bunny pixels-as-meters |
| Riders walk off at the top, leave the screen, re-enter at the bottom | Haiku 5.5 riders not replaced; top-landing jams (Gemini 4 Neon, Qwen4 Max, Mercury 3, Crouton Alpha) |
| 15 ft of floor at the bottom, 10 ft at the top | pile compressed against the bottom comb plate |
| Bodies are solid, no overlap | figures falling through each other; Muse Spark Open riders through the belt |
| Get up only on solid ground with room | recovery dropped by most pages |
| Timestep clamp, first frame dt = 0 | NaN on first frame: Mistral Large 4, both ERNIE takes, Gemini 4 Hydrogen |
| Riders stand upright before the button | GPT-5.6 Sol and GPT-6.1 Terra lying on the belt; Gemini 4 Neon and Qwen4 Max down before reverse |

The dt line is an engineering hint, not physics. Drop it if you want the test to
cover only the physical spec; then the four NaN pages stay a possible failure.

---

## The prompt

Everything below the line goes into `prompts/escalator-reversal-disaster-detailed-prompt.md`.

---

You write simulations where the interesting behavior is supposed to emerge rather than be animated by hand.

Build me a single HTML page: a side-view escalator carrying 15 to 20 people. Then the escalator reverses, at high speed.

## The scene

- **Side view, in profile.** The camera looks at the side of the escalator, the way you would see it from the next escalator over. The incline runs from lower left to upper right.
- **The escalator has real steps.** It is not a ramp or a tilted belt. Each step has a flat tread and a vertical riser, and the treads stay level as they climb. Use real proportions: a 30° incline, steps about 16 inches deep with an 8-inch rise, a vertical rise of about 20 feet between the floors, and two or three flat steps at each end where the steps come out of and go back into the floor at the comb plates. Normal speed is about 100 feet per minute (0.5 m/s) along the incline.
- **A handrail** runs along the incline at about hip height and moves at the same speed as the steps, in the same direction, including after the reversal. Riders hold it with one hand. A rider's grip can fail when the force on it gets too large.
- **Floor at both ends.** At least 15 feet of level floor before the bottom comb plate and at least 10 feet after the top one.
- **Circulation.** People walk toward the escalator from the left across the bottom floor at a normal walking pace, step on, stand on one step, and ride. At the top they step off, walk away from the escalator, and leave the screen on the right. Each one who leaves comes back in from the left at the bottom and walks on again, so the escalator stays at 15 to 20 people. Keep about one person every second step; no two people on the same step.
- **Before the button, everyone rides upright.** Standing on a moving step at constant speed is easy for a real person. Nobody should fall before reversal.

## The people

- Each person is about 5 ft 9 in tall and weighs about 160 lb (73 kg), with a believable split of that mass between head, torso, arms and legs.
- Earth gravity: 32 ft/s² (9.8 m/s²). Nothing else pushes people around: no extra lift, no springs to the sky, no hidden force holding a hip in place.
- Do the physics in meters, kilograms and seconds and convert to pixels only when drawing.
- A standing person stays up by moving their feet and leaning, and loses balance when their center of mass gets outside what their feet can recover.
- Bodies are solid. Two people never occupy the same space, and no one passes through the steps, the floor, the handrail or another person. A falling person collides with people and steps and comes to rest against them.
- A person who has fallen is limp (a ragdoll) while falling, then tries to get up once they are on stationary ground (the floor, not the moving steps) with room around them. A person still lying on the moving steps is carried by them.
- Someone lying on the floor is an obstacle. People walking up behind them step around them or stop, and do not walk through them.

## The reversal

- A control I can press to throw the escalator into reverse, and press again to put it back.
- Reversal goes from 100 ft/min up to about 300 ft/min down within about half a second, fast enough to take everyone off their feet. The handrail reverses with it.
- What follows comes out of the simulation. People stumble, collide, slide, and pile up against each other; a figure that is down is an obstacle to the ones arriving behind it.
- **No scripted disaster.** No keyframed pile, no timeline, no figure that falls because the clock said so. Every figure runs the same rules. If you special-case anything, say so in the notes.
- The art is yours. Stick figures are fine if they move well.

## Simulation loop

- Use a fixed physics timestep (for example 1/120 s, several substeps per frame). Clamp the elapsed time between frames, and treat the first animation frame as having zero elapsed time without dividing by it.

## House rules

- One file. Everything inline — no CDN, no external stylesheet, font, script or image. `data:` URIs are fine.
- No libraries. No physics engine — write your own.
- No network at runtime.
- No `localStorage`, `sessionStorage`, cookies or `indexedDB` — sandboxed frame, they throw.
- Return the file as exactly one fenced `html` block.

## Answer in exactly these sections

### The model

One paragraph, before the file: how a person is represented, what makes one lose balance, and what happens when two of them occupy the same place.

### The page

The single fenced `html` block.

### What it actually does

Having written it, what does the page do when the escalator reverses? Name anything you special-cased or nudged. Say what it does badly — I am going to press the button and watch.
