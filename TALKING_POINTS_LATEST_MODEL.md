# Talking points — open-weights coding: MiniMax M3.1 Flash, DeepSeek V4.1 Flash 1017, Muse Spark Open, Nemotron 3.5 Super VL (2026-10-19)

This file is overwritten for each new model video.

Sources: OpenRouter catalog (synced 2026-10-19 09:11), this repo's `dev.db`, headless-Chrome screenshots of every
page (contact sheets in `[local path]\`, one per round: rows are models,
left column at load, right column 3 s after pressing the page's main button or clicking the center), and
`pnpm check-two-kilobyte-wonder`. Press reports on MiniMax's weight release are linked below.

## The four models

| Model | Released | Weights | Size | Price / M (in / out) |
|---|---|---|---|---|
| MiniMax M3.1 Flash (free) | 2026-10-19 | announced for Oct 23, not on HF yet | not published | free on OpenRouter; press reports $0.15 flat API price |
| DeepSeek V4.1 Flash 1017 | 2026-10-17 | HF `deepseek-ai/DeepSeek-V4.1-Flash-1017` | sparse MoE, size not in catalog | $0.15 / $0.60, doubled weekdays 01:00–04:00 and 06:00–10:00 UTC |
| Meta Muse Spark Open | 2026-10-15 | HF `meta-models/Muse-Spark-Open-816B-A42B` | 816B total / 42B active | $1.25 / $4.25 |
| NVIDIA Nemotron 3.5 Super VL (free) | 2026-10-15 | HF `nvidia/NVIDIA-Nemotron-3.5-Super-VL` | 120B total / 12B active | free on OpenRouter |

- MiniMax M3.1 Flash is new to this repo. The only MiniMax model run here before is M3 (paid), which is in one of
  these 8 rounds (cybertruck-rally).
- DeepSeek V4.1 Flash 1017 is a dated snapshot of V4.1 Flash (2026-09-10).
- MiniMax weights: press reports say MiniMax set October 23 for the weight release and gave no license, size or
  format ([huggingnews](https://huggingnews.com/ai/minimax-sets-oct-23-weight-release-for-m31-flash-ai-model-a3ac7182),
  [pasqualepillitteri.it](https://pasqualepillitteri.it/en/news/25582/minimax-m3-1-flash-announced-space-bunny)).
  MiniMax's own post was not found.

## Run totals, 8 coding rounds

All runs `maxTokens` 128,000 except DeepSeek's cybertruck-rally, drop-the-slinky and two-kilobyte-wonder (10-17,
64,000 default).

| Model | Pages that render a scene | Defects seen | Output tokens (avg / run) | Time per run (avg, range) | Cost, 8 runs |
|---|---|---|---|---|---|
| MiniMax M3.1 Flash | 7 of 8 | escalator blank (JS error); slinky drawn on a diagonal | 55,321 | 472 s (273–774) | $0 |
| DeepSeek V4.1 Flash 1017 | 4 of 8 | cat and unicorn empty; cybertruck and bird cut off mid-file | 66,951 | 389 s (194–785) | $0.29 recorded (bird run recorded $0) |
| Muse Spark Open | 8 of 8 | escalator riders drawn off the belt | 27,010 | 213 s (155–312) | $0.93 |
| Nemotron 3.5 Super VL | 7 of 8 | cat page crashes (JS error); 2 KB piece in a 128 px canvas; slinky collapses slowly | 21,834 | 69 s (46–106) | $0 |

- Finish reasons: MiniMax `stop` 8/8, Muse `stop` 8/8, Nemotron `stop` 8/8. DeepSeek `stop` 4, `length` 3
  (cybertruck at 64k; spinning-cat-meme and neon-unicorn-frappuccino at 128k), `error` 1 (bird, stream ended mid-file).
- DeepSeek's spinning-cat-meme and neon-unicorn-frappuccino spent all 128,000 tokens on reasoning and returned an
  empty answer.
- MiniMax's pages are the largest: 20–67 KB, against Muse 8–38 KB, Nemotron 7–20 KB, DeepSeek 5–34 KB
  (excluding the 2 KB round).

## Round by round

**spinning-cat-meme** (Oiia cat: a cat in a living room lifts off and spins when clicked)
- MiniMax: furnished room with window, painting, plant and sofa; white cat; on click it turns edge-on and the
  status reads "LIFTOFF".
- Muse: furnished room, cream cat; on click it rises, an "oiia oiia oiia" caption appears, status "STAGE 1 — LIFT OFF".
- Nemotron: black page with a Mute button. `ReferenceError: Cannot access 'catX' before initialization`.
- DeepSeek: no answer (128k tokens of reasoning).

**escalator-reversal-disaster** (15–20 riders, reverse at high speed, the pile-up must emerge from the simulation)
- DeepSeek: 18 stick figures on the steps; after REVERSE they slide down and pile up at the bottom, two stay at the top.
- Nemotron: riders on stepped blocks; after reverse they bunch toward the bottom.
- Muse: control panel counts riders falling (6 of 18 after 3 s), but the figures are drawn scattered below the belt,
  not on it.
- MiniMax: header and stats bar render, the scene stays blank. `TypeError: Cannot set properties of null (setting 'r')`
  in its contact code, before and after the button press (`best.r = …` when no surface was found).

**umbrella-in-high-wind** (wind rises, umbrella flexes and inverts, rain follows the wind, person braces)
- All four render and animate.
- MiniMax: city skyline at dusk, person in a coat bracing, canopy flexing, readouts for wind (6.6 → 10.8 m/s after a
  gust), frame load and grip, wind slider with calm/fresh/gale/storm marks.
- DeepSeek: night rain, orange umbrella, wind 4.4 → 5.1 m/s, grip meter.
- Muse: rain over a city silhouette, person with a dark umbrella, wind 2.2 m/s at 3 s with auto-rise on.
- Nemotron: stick figure holding the umbrella at full arm's length overhead, wind 1.1 → 2.7 m/s.

**cybertruck-rally** (three.js allowed from one CDN, stadium, crowd, hills, debris, trucks colliding)
- MiniMax: top-down oval stadium with a crowd ring, mounds, crates, tires and labeled rival trucks.
- Muse: 3D arena, crowd in the stands, ramps, tire stacks, trucks moving.
- Nemotron: 3D arena, darker, trucks and debris visible.
- DeepSeek (10-17 run): HUD only. The file stops mid-function at the 64,000-token ceiling.

**bird-breakdance-animation**
- MiniMax: "WING BREAK", a shoebill on a stage with a halftone sun, speakers and move cards (WINDMILL → SWING KICK
  between frames).
- Muse: "PIGEON BREAKS", a pigeon on cardboard in an alley with a boombox and move buttons (TOP ROCK, 6-STEP, FREEZE,
  WINDMILL, HEADSPIN); after WINDMILL it is upside down.
- Nemotron: a small bird on a black stage with a speed slider and a "Drop the beat" button.
- DeepSeek: HUD and controls only. The response stream ended with an error mid-file (`finishReason=error`).

**two-kilobyte-wonder** (2,048-byte budget, model reports its own byte count)

| Model | Bytes | Own count | Pitch |
|---|---|---|---|
| MiniMax | 2,013 | 2,010 (miss by 3) | a tortoise carrying an acacia through a sunset desert |
| Muse | 1,530 | 1,530 (exact) | a humpback whale breaching at sunset |
| DeepSeek | 1,464 | 1,465 (exact, trailing newline) | no pitch section (checker: "missing The pitch"); draws a jellyfish |
| Nemotron | 961 | 955 (miss by 6) | a firefly in a jar on a moonlit windowsill, drawn in a 128×128 canvas in the top-left corner |

**neon-unicorn-frappuccino** (customers as dots, 1-in-6 unicorn roll per drink, the shop reacts to the count inside)
- MiniMax: "THE 1-IN-6 FRAPPUCCINO", a dark neon shop interior with counters for served, unicorns, observed rate,
  catastrophes, inside (1/8 → 2/8), waiting.
- Muse: "STARBLOCKS COFFEE", top-down shop with tables, queue outside, stats including "barista sanity" and
  "containment field"; 8/8 inside after 3 s.
- Nemotron: a stats panel and a small shop building with customers queuing outside.
- DeepSeek: no answer (128k tokens of reasoning).

**drop-the-slinky** (bottom must stay put until the collapse reaches it; frames at release, +120, +300, +600 ms)
- Muse: the top falls, the bottom stays on the marker line until the coils meet it, then the whole slinky falls.
- DeepSeek: the slinky is fully collapsed onto the marker line at 202 ms on its clock and gone by 535 ms.
- Nemotron: the bottom stays on the marker, but at 1,097 ms on its clock the top has moved about a quarter of the length.
- MiniMax: its readouts show the bottom leaving the marker at 396 ms simulated time. The slinky is drawn along a 45°
  diagonal from the support, because `drawSlinky` passes the vertical position as both x and y
  (`screenPoint(positions[i], positions[i])`).

## Arena links (all runs private until curated at /publish)

- spinning-cat-meme `/benchmarks/coding/challenges/spinning-cat-meme/arena?session=65931746-101d-4b45-af8b-51403ecf5935`
- escalator-reversal-disaster `/benchmarks/coding/challenges/escalator-reversal-disaster/arena?session=51fe8136-1cce-4d0b-803e-d01d201e9863`
- umbrella-in-high-wind `/benchmarks/coding/challenges/umbrella-in-high-wind/arena?session=8d40774d-4e59-4d6a-a0b2-03b1e5a86ba9`
- cybertruck-rally `/benchmarks/coding/challenges/cybertruck-rally/arena?session=b4d77d6c-ccbc-42e0-b9ec-dbf69c118e15`
- bird-breakdance-animation `/benchmarks/coding/challenges/bird-breakdance-animation/arena?session=483e2d94-d59e-4050-8fa1-d9500d88cdcb`
- two-kilobyte-wonder `/benchmarks/coding/challenges/two-kilobyte-wonder/arena?session=3cffe64d-9edc-4942-9ab8-efb26c501036`
- neon-unicorn-frappuccino `/benchmarks/coding/challenges/neon-unicorn-frappuccino/arena?session=a50eb01a-1d8b-4cf8-96f3-5a05d7b3ebf0`
- drop-the-slinky `/benchmarks/coding/challenges/drop-the-slinky/arena?session=576dc502-4d16-4cb0-882d-d689b05bab54`

## Limits of this comparison

- One take per model per round. Screenshots cover load and 3 s after one action; interactive controls beyond the
  main button were not exercised.
- Headless Chrome renders WebGL through SwiftShader; a page that looks dark here may look different on a GPU.
- DeepSeek's three 10-17 runs had a 64k ceiling, the other 29 runs 128k.
