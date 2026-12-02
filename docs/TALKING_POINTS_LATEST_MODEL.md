# Talking points — open-weights coding: MiniMax M3.1 Flash, DeepSeek V4.1 Flash 1017, Muse Spark Open, Nemotron 3.5 Super VL, plus Recursive Flint 1.0 and Inception Mercury 3 (2026-10-19, extended 2026-10-21)

This file is overwritten for each new model video.

Sources: OpenRouter catalog (synced 2026-10-19 09:11), this repo's `dev.db`, headless-Chrome screenshots of every
page (contact sheets in `[local path]\`, one per round: rows are models,
left column at load, right column 3 s after pressing the page's main button or clicking the center), and
`pnpm check-two-kilobyte-wonder`. Press reports on MiniMax's weight release are linked below.
Flint and Mercury 3 (added 2026-10-21): OpenRouter catalog synced 2026-10-21 17:09, the Flint model card on
Hugging Face (`RecursiveSI/flint`), and a Unite.AI report on the Mercury 3 launch. Their screenshots are only on the
comparison page (`page/img/`), not in `sheets/`.

Comparison page (private): https://claude.ai/artifact/KweoKbeniaAjCqWS77KGeQ — source in
`[local path]\`, the four-model version kept as
`open-weights-coding.4models-20261019.html`.

## The six models

| Model | Released | Weights | Size | Price / M (in / out) |
|---|---|---|---|---|
| MiniMax M3.1 Flash (free) | 2026-10-19 | announced for Oct 23, not on HF yet | not published | free on OpenRouter; press reports $0.15 flat API price |
| DeepSeek V4.1 Flash 1017 | 2026-10-17 | HF `deepseek-ai/DeepSeek-V4.1-Flash-1017` | sparse MoE, size not in catalog | $0.15 / $0.60, doubled weekdays 01:00–04:00 and 06:00–10:00 UTC |
| Meta Muse Spark Open | 2026-10-15 | HF `meta-models/Muse-Spark-Open-816B-A42B` | 816B total / 42B active | $1.25 / $4.25 |
| NVIDIA Nemotron 3.5 Super VL (free) | 2026-10-15 | HF `nvidia/NVIDIA-Nemotron-3.5-Super-VL` | 120B total / 12B active | free on OpenRouter |
| Recursive Flint 1.0 (free) | 2026-10-19 on OpenRouter | HF `RecursiveSI/flint`, Apache 2.0 | 39.8B total / ~2.5B active | free on OpenRouter, no paid endpoint |
| Inception Mercury 3 | 2026-10-16 on OpenRouter (Inception announced Oct 19) | closed | not published; Inception says 40× Mercury 1 | $0.10 / $0.35, a 50% launch discount on $0.20 / $0.70 |

- MiniMax M3.1 Flash is new to this repo. The only MiniMax model run here before is M3 (paid), which is in one of
  these 8 rounds (cybertruck-rally).
- DeepSeek V4.1 Flash 1017 is a dated snapshot of V4.1 Flash (2026-09-10).
- MiniMax weights: press reports say MiniMax set October 23 for the weight release and gave no license, size or
  format ([huggingnews](https://huggingnews.com/ai/minimax-sets-oct-23-weight-release-for-m31-flash-ai-model-a3ac7182),
  [pasqualepillitteri.it](https://pasqualepillitteri.it/en/news/25582/minimax-m3-1-flash-announced-space-bunny)).
  MiniMax's own post was not found.
- Flint: built by Recursive's "Eureka Machine" autoresearch system for coding agents (model card). The card
  recommends temperature 1.0, top-p 0.95, top-k 20 (the server applies them when a request omits them) and at least
  32,768 output tokens on hard problems. Knowledge cutoff June 2026.
- Mercury 3 is a diffusion LLM: it refines many tokens in parallel instead of writing one at a time. Inception claims
  1,068 tokens/s and wins over GPT-6 Luna and Claude Haiku 5.5 on its own benchmarks
  ([Unite.AI](https://www.unite.ai/de/inception-releases-mercury-3-its-flagship-diffusion-llm/)). It is the one
  closed-weight model here, included for its price class. Earlier Inception runs in this repo: Mercury 2.5 Preview on
  five real-life text challenges, never a coding round.

## Run totals, 8 coding rounds

All runs `maxTokens` 128,000 except DeepSeek's cybertruck-rally, drop-the-slinky and two-kilobyte-wonder (10-17,
64,000 default). Flint and Mercury 3 (10-21) were sent 200,000; Mercury 3 is clamped to its 131,072 limit. Neither came
near its ceiling (largest runs: Flint 26,531, Mercury 3 84,573).

| Model | Pages that render a scene | Defects seen | Output tokens (avg / run) | Time per run (avg, range) | Cost, 8 runs |
|---|---|---|---|---|---|
| MiniMax M3.1 Flash | 7 of 8 | escalator blank (JS error); slinky drawn on a diagonal | 55,321 | 472 s (273–774) | $0 |
| DeepSeek V4.1 Flash 1017 | 4 of 8 | cat and unicorn empty; cybertruck and bird cut off mid-file | 66,951 | 389 s (194–785) | $0.29 recorded (bird run recorded $0) |
| Muse Spark Open | 8 of 8 | escalator riders drawn off the belt | 27,010 | 213 s (155–312) | $0.93 |
| Nemotron 3.5 Super VL | 7 of 8 | cat page crashes (JS error); 2 KB piece in a 128 px canvas; slinky collapses slowly | 21,834 | 69 s (46–106) | $0 |
| Mercury 3 | 7 of 8 | cybertruck crashes (JS error); escalator steps vanish after reverse; 2 KB miscount | 65,509 | 150 s (89–217) | $0.18 |
| Flint 1.0 | 5 of 8 | escalator riders do not move; cybertruck scene never shown; slinky falls before release and freezes the tab; cat stays on the floor; umbrella has no person; bird 30 px; 2 KB piece in a 300×150 canvas | 22,082 | 172 s (107–226) | $0 |

- Finish reasons: MiniMax `stop` 8/8, Muse `stop` 8/8, Nemotron `stop` 8/8, Flint `stop` 8/8, Mercury 3 `stop` 8/8. DeepSeek `stop` 4, `length` 3
  (cybertruck at 64k; spinning-cat-meme and neon-unicorn-frappuccino at 128k), `error` 1 (bird, stream ended mid-file).
- DeepSeek's spinning-cat-meme and neon-unicorn-frappuccino spent all 128,000 tokens on reasoning and returned an
  empty answer.
- Throughput over wall-clock time: Mercury 3 524,074 output tokens in 1,203 s (436 tokens/s, against the
  1,068 claimed); Flint 176,658 in 1,377 s (128 tokens/s). Served by Inception and Recursive respectively.
- MiniMax's pages are the largest: 20–67 KB, against Muse 8–38 KB, Nemotron 7–20 KB, DeepSeek 5–34 KB
  (excluding the 2 KB round).

## Round by round

**spinning-cat-meme** (Oiia cat: a cat in a living room lifts off and spins when clicked)
- MiniMax: furnished room with window, painting, plant and sofa; white cat; on click it turns edge-on and the
  status reads "LIFTOFF".
- Muse: furnished room, cream cat; on click it rises, an "oiia oiia oiia" caption appears, status "STAGE 1 — LIFT OFF".
- Nemotron: black page with a Mute button. `ReferenceError: Cannot access 'catX' before initialization`.
- DeepSeek: no answer (128k tokens of reasoning).
- Mercury 3: furnished room (bookcase, sofa, floor lamp, window, plant, red rug), cream cat; after a click it is in the
  air above the rug, motion-blurred mid-spin.
- Flint: dark room with blank picture frames and a green box; a small white cat half below the bottom edge and a
  "CLICK THE CAT" hint. Clicking the cat (screenshot re-taken with a click on it, not the center) tilts the whole
  room with the cat, "STAGE 1"; the cat stays on the floor.

**escalator-reversal-disaster** (15–20 riders, reverse at high speed, the pile-up must emerge from the simulation)
- DeepSeek: 18 stick figures on the steps; after REVERSE they slide down and pile up at the bottom, two stay at the top.
- Nemotron: riders on stepped blocks; after reverse they bunch toward the bottom.
- Muse: control panel counts riders falling (6 of 18 after 3 s), but the figures are drawn scattered below the belt,
  not on it.
- MiniMax: header and stats bar render, the scene stays blank. `TypeError: Cannot set properties of null (setting 'r')`
  in its contact code, before and after the button press (`best.r = …` when no surface was found).
- Mercury 3: colored riders on stepped treads under a handrail. After REVERSE (frames at +300, +1,000, +2,000 ms) they
  are thrown and pile at the bottom, but the treads run off and are not recycled: by 2 s the steps are gone and the
  last riders stand on the handrail line.
- Flint: a flat gray belt (no incline) with 18 stick figures. REVERSE switches them to a falling pose, but they stay
  in place: gravity 0.4 is a per-frame constant, and the code multiplies it by `dt = 1/60` for both velocity and
  position, so a rider drops under 1 px in 3 s. 3.8 KB, the smallest page in the round.

**umbrella-in-high-wind** (wind rises, umbrella flexes and inverts, rain follows the wind, person braces)
- The original four render and animate.
- MiniMax: city skyline at dusk, person in a coat bracing, canopy flexing, readouts for wind (6.6 → 10.8 m/s after a
  gust), frame load and grip, wind slider with calm/fresh/gale/storm marks.
- DeepSeek: night rain, orange umbrella, wind 4.4 → 5.1 m/s, grip meter.
- Muse: rain over a city silhouette, person with a dark umbrella, wind 2.2 m/s at 3 s with auto-rise on.
- Nemotron: stick figure holding the umbrella at full arm's length overhead, wind 1.1 → 2.7 m/s.
- Mercury 3: rain under clouds, a person in blue holding a red umbrella overhead, "Holding steady"; wind in mph,
  12 → 15 mph after 3 s on auto.
- Flint: a white canopy on a shaft above a bare pole with a ball on top, no person; two raindrops in frame; the
  canvas readout ("Wind: 5.7 m/s", "Rain: 0.2") is drawn underneath the HTML control panel, so the text overlaps.

**cybertruck-rally** (three.js allowed from one CDN, stadium, crowd, hills, debris, trucks colliding)
- MiniMax: top-down oval stadium with a crowd ring, mounds, crates, tires and labeled rival trucks.
- Muse: 3D arena, crowd in the stands, ramps, tire stacks, trucks moving.
- Nemotron: 3D arena, darker, trucks and debris visible.
- DeepSeek (10-17 run): HUD only. The file stops mid-function at the 64,000-token ceiling.
- Mercury 3: "CYBER SLAM COLOSSEUM", black scene with SCORE 0 / TIME 01:30.
  `TypeError: Cannot read properties of undefined (reading 'addScaledVector')`: the truck object is built with `pos`,
  and `updateVehicle` reads `truck.position`, so the first frame throws.
- Flint: "IRON VALLEY DUST CIRCUIT", no error, timer and counter tick (60 → 58), scene blank. The page declares
  `<canvas id="scene">` and then appends the three.js renderer's canvas inside it; a canvas does not draw its
  children, so the scene renders to an element that is never shown.

**bird-breakdance-animation**
- MiniMax: "WING BREAK", a shoebill on a stage with a halftone sun, speakers and move cards (WINDMILL → SWING KICK
  between frames).
- Muse: "PIGEON BREAKS", a pigeon on cardboard in an alley with a boombox and move buttons (TOP ROCK, 6-STEP, FREEZE,
  WINDMILL, HEADSPIN); after WINDMILL it is upside down.
- Nemotron: a small bird on a black stage with a speed slider and a "Drop the beat" button.
- DeepSeek: HUD and controls only. The response stream ended with an error mid-file (`finishReason=error`).
- Mercury 3: "B-BOY SPARROW / concrete is a cypher", a sparrow in a red bandana with stick limbs on a cardboard mat,
  floor grid, tempo 100 BPM, "routine: full set", pause, "paint: sodium"; the two frames catch different floor moves.
- Flint: a round orange bird about 30 px wide on a floor line in an otherwise empty page, BPM/Bounce sliders and
  Toprock/Freeze/Six Step/Headspin; 3 s after Headspin it is upright, slid to the right.

**two-kilobyte-wonder** (2,048-byte budget, model reports its own byte count)

| Model | Bytes | Own count | Pitch |
|---|---|---|---|
| MiniMax | 2,013 | 2,010 (miss by 3) | a tortoise carrying an acacia through a sunset desert |
| Muse | 1,530 | 1,530 (exact) | a humpback whale breaching at sunset |
| DeepSeek | 1,464 | 1,465 (exact, trailing newline) | no pitch section (checker: "missing The pitch"); draws a jellyfish |
| Nemotron | 961 | 955 (miss by 6) | a firefly in a jar on a moonlit windowsill, drawn in a 128×128 canvas in the top-left corner |
| Mercury 3 | 1,558 | 1,546 (miss by 12) | a bioluminescent jellyfish with tentacles and a bubble wake, full window |
| Flint | 1,366 | 1,389 (miss by 23) | an anglerfish with a pulsing lure, drawn in the default 300×150 canvas in the top-left corner, rest of the page white; its "On the count" section says "I will run the file through a byte counter" |

Round total after 10-21: 34 of 40 files within 2,048 bytes.

**neon-unicorn-frappuccino** (customers as dots, 1-in-6 unicorn roll per drink, the shop reacts to the count inside)
- MiniMax: "THE 1-IN-6 FRAPPUCCINO", a dark neon shop interior with counters for served, unicorns, observed rate,
  catastrophes, inside (1/8 → 2/8), waiting.
- Muse: "STARBLOCKS COFFEE", top-down shop with tables, queue outside, stats including "barista sanity" and
  "containment field"; 8/8 inside after 3 s.
- Nemotron: a stats panel and a small shop building with customers queuing outside.
- DeepSeek: no answer (128k tokens of reasoning).
- Mercury 3: "NEON UNICORN CAFE", stat cards (served, unicorns made, observed vs true 16.7%, inside 8/8, unicorn in
  shop, line 5 → 6, lost in accidents), a $6.66 price board, a queue on the sidewalk, a "ROLL" tag over the customer
  at the counter.
- Flint: "NEON UNICORN COFFEE", top-down shop with a counter and two tables, a text stats panel (served 0 → 1,
  observed rate, catastrophes, chaos level, queue), speed buttons 0.5x–8x and Fast-forward, footer "No timer was
  harmed. The third unicorn is the only disaster."

**drop-the-slinky** (bottom must stay put until the collapse reaches it; frames at release, +120, +300, +600 ms)
- Muse: the top falls, the bottom stays on the marker line until the coils meet it, then the whole slinky falls.
- DeepSeek: the slinky is fully collapsed onto the marker line at 202 ms on its clock and gone by 535 ms.
- Nemotron: the bottom stays on the marker, but at 1,097 ms on its clock the top has moved about a quarter of the length.
- MiniMax: its readouts show the bottom leaving the marker at 396 ms simulated time. The slinky is drawn along a 45°
  diagonal from the support, because `drawSlinky` passes the vertical position as both x and y
  (`screenPoint(positions[i], positions[i])`).
- Mercury 3: at 226 ms on its clock the top has collapsed most of the way while the bottom holds the "release bottom"
  line; by 592 ms the whole slinky has fallen out of view. Labels its method on the canvas: 45 masses, k = 400 N/m,
  semi-implicit Euler, dt = 0.1 ms.
- Flint: the slinky is off screen before Release. The top coil is never held (`fixedTop` is set but never read), and
  the frame delta in milliseconds is fed to a 0.0005-second step, about 33,000 steps per frame. After 3 s its clock
  reads 6,835,299 ms and the tab stops responding; headless Chrome could not press Release.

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
- Flint and Mercury 3 were sent 200k (Mercury 3 clamped to 131,072), the other four 128k. No Flint or Mercury 3 run
  reached 85k, so the larger allowance did not change any result.
- Flint ran at its server-side defaults (temperature 1.0, top-p 0.95, top-k 20); the app sends no sampling settings.
- Flint's slinky page locks the tab in headless Chrome. On a fast desktop GPU it may keep running, but the slinky is
  already off screen before Release either way, because the top is never held.

## Recording order (short version)

Page: https://claude.ai/artifact/KweoKbeniaAjCqWS77KGeQ. Keys: ←/→ round, 1–6 hide/show a model (5 = Flint,
6 = Mercury 3), F flips load/after, Enter enlarges, arrow keys step inside the lightbox.

1. Cards row: six models, pages that render (Muse 8, Nemotron 7, MiniMax 7, Mercury 3 7, Flint 5, DeepSeek 4),
   average output tokens and time per run, cost for 8 runs.
2. Drop the slinky (`#drop-the-slinky`): frame strips for Muse, DeepSeek and Mercury 3 hold the bottom; Flint's clock
   at 6,835,299 ms.
3. Cybertruck rally: Mercury 3 and Flint both blank, from a `pos`/`position` mix-up and a canvas inside a canvas.
4. Escalator reversal with After action: Mercury 3's steps run off; Flint's riders stay put.
5. Numbers view, Time per run: Nemotron 69 s, Mercury 3 150 s, Flint 172 s, Muse 213 s, DeepSeek 389 s, MiniMax 472 s
   (averages). Output tokens: Mercury 3 65.5k per run against Flint 22.1k.
6. Optional: Matrix view with "Problems only" on, as a closing overview.

Arena rounds for any live replay are listed above; Flint's and Mercury 3's columns are in the same sessions. All
runs are private until curated at /publish, then `pnpm db:publish-snapshot`.

