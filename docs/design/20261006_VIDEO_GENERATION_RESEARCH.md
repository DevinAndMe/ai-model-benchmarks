# Video generation on OpenRouter — research for two new categories

2026-10-06. Question: can this app benchmark video models the way it benchmarks image models,
as two categories (text-to-video, image-to-video), one video per model per challenge, at most
5 seconds, and with a challenge that turns photos of Johanna (front, or front + side) into
short clips? What does it cost, and what do the models refuse?

Nothing in the app generates video yet. Everything below comes from OpenRouter's video API,
its docs, and seven test calls ($0.76 spent; balance afterward $11.21).

## The API

- `POST /api/v1/videos` → 202 with a job `id`. `GET /api/v1/videos/{id}` → `pending`,
  `in_progress`, `completed` (with `unsigned_urls` and `usage.cost`) or `failed`.
  `GET /api/v1/videos/{id}/content?index=0` with the API key → the mp4 (401 without it).
- Request fields: `model`, `prompt`, `duration`, `resolution`, `aspect_ratio` (or `size`),
  `frame_images` (`first_frame` / `last_frame`), `input_references` (reference images),
  `generate_audio`, `seed`, `callback_url`, `provider` passthrough.
- `GET /api/v1/videos/models` lists, per model: `supported_durations`, `supported_resolutions`,
  `supported_aspect_ratios`, `supported_frame_images`, `generate_audio`, `pricing_skus`,
  `allowed_passthrough_parameters`. It does **not** say whether a model takes
  `input_references` or how many.
- The catalog sync stores these models with prompt/completion price `"0"`, the same blind spot
  the image models had. Pricing has to come from `pricing_skus`.
- Jobs are asynchronous, so a run interrupted by a crash or power cut can be recovered: store the
  job id when submitting, poll it again later, download. A finished video was re-downloaded by
  id 2 minutes after completion. How long OpenRouter keeps it is not documented.
- Submit to download took 33–40 s for the Grok clips and 66 s for Wan 2.7 (20 s polling
  interval, so upper bounds). Video is not eligible for Zero Data Retention.

## Restrictions

| Restriction | Detail |
|---|---|
| Minimum duration | Grok Imagine (all three): 1 s. Wan 3.0 / 2.7: 2 s. Kling 3.0, HappyHorse: 3 s. Seedance, Veo: 4 s. HeyGen, Hailuo 3 / 3 Max, FLUX.3 Video, Kling O1, Wan 2.6: 5 s. |
| Fixed durations | Veo 3.1 (all): 4, 6 or 8 s only, so 4 s under a 5 s cap. Kling O1 and Wan 2.6: 5 or 10. |
| Over the 5 s cap | Hailuo 2.3 (6 or 10 s only) cannot be run. |
| Reference images | Accepted two references: Grok Imagine Video (original), Wan 2.7. Rejected with a 400 (free): Grok Imagine Video 1.5 Lite ("`input_references` is not supported"), Veo 3.1 Lite ("provider integration … does not support image input references"). Described as reference-capable but untested: Seedance 2.x, Wan 2.6 / 3.0, HappyHorse 1.0 / 1.1, Hailuo 2.3. |
| Real faces | Seedance 2.0 Fast rejected a photoreal portrait of a **fictional** person: `InputImageSensitiveContentDetected.PrivacyInformation` — "may contain real person". Assume every Seedance model refuses photos of Johanna. Veo exposes a `personGeneration` passthrough; untested. Grok and Wan accepted the photoreal portraits. |
| Aspect ratio with a first frame | Grok 1.5 Lite returned 544×544 for a 16:9 request because the first-frame image was square. The output follows the input image. |
| Audio | Grok returns an AAC track whether asked or not (`generate_audio: null` in its listing). Veo and Kling price audio separately. Wan 2.7 also returned audio. |
| 5-second billing minimum | Measured on the first video rounds: Kling 3.0 Std billed $0.42 for a 3.04 s clip (5 × $0.084/s). With Wan 2.7's $0.50 for 2 s (5 × $0.10) this is a minimum charge the SKUs do not state. Grok bills exact seconds. Estimates now assume the minimum for every non-Grok model. |
| Moderation is billed | Grok Imagine Video 1.5 Lite rejected one clown clip after generating it ("Generated video rejected by content moderation", `finish_reason: content_filter`) and billed $0.09. The identical retry passed. |
| Output resolution | Kling 3.0 Std returned 1920×1080 for a 720p request. |
| Billing surprises | Wan 2.7 billed $0.50 for a 2-second 720p reference-to-video clip; its listed price is $0.10/s. Consistent with a 5-second minimum charge or a separate reference-to-video rate; the generation record carries no breakdown. Grok billed exactly its listed price (3 s × $0.02 = $0.06; + $0.01 per input image). |

## Cost of one video per model

At 5 seconds (Veo 4 s), lowest resolution offered and at 720p. Grok, Veo, Kling, Wan, Hailuo,
Runway and FLUX bill per second. Seedance bills per "video token"; its numbers here use
width × height × 24 fps × seconds / 1024 and are **unverified**.

| Model | Durations | Frames | Lowest res | 5 s at lowest res | 5 s at 720p |
|---|---|---|---|---|---|
| bytedance/seedance-1-5-pro | 4–12 s | first + last | 480p | ~$0.06 | ~$0.13 |
| x-ai/grok-imagine-video-1.5-lite | 1–15 s | first | 480p | $0.10 | $0.15 |
| heygen/heygen-video-1 | 5–15 s | first | 480p | $0.10 | — (768p $0.15) |
| google/veo-3.1-lite (4 s, no audio) | 4/6/8 s | first + last | 720p | $0.12 | $0.12 |
| bytedance/seedance-2.0-mini | 4–15 s | first + last | 480p | ~$0.17 | ~$0.38 |
| bytedance/seedance-2.0-fast | 4–15 s | first + last | 480p | ~$0.20 | ~$0.45 |
| minimax/hailuo-3-max | 5–15 s | first + last | 480p | $0.25 | — (768p $0.40) |
| alibaba/wan-3.0 | 2–30 s | first | 480p | $0.25 | $0.50 |
| x-ai/grok-imagine-video | 1–15 s | first | 480p | $0.25 | $0.35 |
| google/veo-3.1-fast (4 s, no audio) | 4/6/8 s | first + last | 720p | $0.32 | $0.32 |
| alibaba/wan-3.0-prime | 2–30 s | first | 480p | $0.34 | $0.70 |
| bytedance/seedance-2.0 | 4–15 s | first + last | 480p | ~$0.34 | ~$0.76 |
| x-ai/grok-imagine-video-1.5 | 1–15 s | first | 480p | $0.40 | $0.70 |
| alibaba/wan-2.6 | 5/10 s | first | 720p | $0.40 | $0.40 |
| kwaivgi/kling-v3.0-std | 3–15 s | first + last | 720p | $0.42 | $0.42 |
| alibaba/happyhorse-1.1 | 3–15 s | first | 720p | $0.49 | $0.49 |
| alibaba/wan-2.7 | 2–10 s | first + last | 720p | $0.50 | $0.50 |
| bytedance/seedance-2.5 | 4–30 s | first + last | 480p | ~$0.52 | ~$1.16 |
| kwaivgi/kling-v3.0-pro | 3–15 s | first + last | 720p | $0.56 | $0.56 |
| kwaivgi/kling-video-o1 | 5/10 s | first + last | 720p | $0.56 | $0.56 |
| runway/gen-4.5 | 2–10 s | first | 720p | $0.60 | $0.60 |
| minimax/hailuo-3 | 5–15 s | first + last | 2K | $0.65 | — |
| google/veo-3.1 (4 s, no audio) | 4/6/8 s | first + last | 720p | $0.80 | $0.80 |
| black-forest-labs/flux-3-video | 5–20 s | first + last | 720p | $0.85 | $0.85 |

Not listed: FLUX Video Edit, FLUX Video Upscale and Runway Aleph 2 edit an existing video;
HeyGen Avatar IV turns a photo into a talking head with a chosen voice. OpenAI Sora 2 Pro has
left OpenRouter.

**Per-challenge lineups** (one video each):

- Budget, 5 models at lowest resolution — Grok 1.5 Lite, Seedance 1.5 Pro, Veo 3.1 Lite,
  Hailuo 3 Max, Wan 3.0: **~$0.78 per challenge**, ~$9.40 for 12 challenges.
- Quality, 6 models at 720p — Veo 3.1, Kling 3.0 Pro, Grok 1.5, Seedance 2.0, Wan 3.0 Prime,
  Runway Gen-4.5: **~$4.10 per challenge**, ~$49 for 12.
- xAI family only — Grok 1.5 Lite, Grok 1.5, Grok original at 480p, 5 s: $0.75 per challenge.

Audio on adds roughly 50% on Veo and Kling.

## Test results

Fictional reference person generated with FLUX.2 Klein ($0.029 for both): front
`https://johanna-benchmarks-assets.s3.amazonaws.com/probes/video-2026-10-06/front.jpg`,
profile `…/profile.jpg`.

| # | Model, mode | Cost | Result | Video |
|---|---|---|---|---|
| A | Grok 1.5 Lite, text-to-video, 3 s 480p — "a full glass of water nudged off a kitchen table by a cat's paw shatters on the tile floor" | $0.06 | Two glasses on the table, the prompt names one. The falling glass lands intact and does not shatter; water splashes. | [A](https://johanna-benchmarks-assets.s3.amazonaws.com/probes/video-2026-10-06/1791315888958-857d0ef2-A-grok-lite-t2v.mp4) |
| B | Grok 1.5 Lite, first frame = front portrait, 3 s 480p — "smiles and waves with her right hand" | $0.07 | Identity held. Waves with her right hand. 544×544 output. | [B](https://johanna-benchmarks-assets.s3.amazonaws.com/probes/video-2026-10-06/1791315889366-5b6c8be9-B-grok-lite-i2v.mp4) |
| C | Grok 1.5 Lite, 2 references | $0 | 400: references not supported. | — |
| D | Seedance 2.0 Fast, 2 references, 4 s 480p | $0 | 400: input images "may contain real person". | — |
| E | Wan 2.7, 2 references, 2 s 720p — "rides a red bicycle along a beach boardwalk on a sunny morning, camera tracking alongside, face in three-quarter view" | $0.50 | Hair and sweater match; strict side view (asked: three-quarter); overcast (asked: sunny); face too small to judge identity. 30 fps, has audio. | [E](https://johanna-benchmarks-assets.s3.amazonaws.com/probes/video-2026-10-06/1791315889545-ce6e1a33-E-wan27-refs.mp4) |
| F | Grok Imagine Video (original), same 2 references and prompt, 2 s 480p | $0.104 | Same face as the references in three-quarter view, sunny morning, boardwalk, red bicycle. | [F](https://johanna-benchmarks-assets.s3.amazonaws.com/probes/video-2026-10-06/1791315889943-69c5c2ed-F-grok-orig-refs.mp4) |
| G | Veo 3.1 Lite, 2 references | $0 | 400: OpenRouter's integration does not support reference images. | — |

## Paths for the "me in various situations" challenge

1. **Reference-to-video** with front + side photos. Works today on Grok Imagine Video ($0.25
   for 5 s at 480p) and Wan 2.7 ($0.50). Untested: Wan 2.6 / 3.0, HappyHorse, Hailuo 2.3
   (6 s minimum, excluded). Seedance refuses real faces. Small lineup.
2. **First-frame image-to-video** with the front photo. Every model in the table takes a first
   frame, but each clip starts from that exact photo — studio background, same pose — and has
   to move away from it. Good for "turn your head and look over your right shoulder", which
   the side photo then scores. Seedance will likely refuse here too (untested).
3. **Two steps**: an image model that takes several reference images (Nano Banana 2 / 2.1,
   Seedream 5.0 Pro takes up to 14, FLUX.3 up to 10) places Johanna in the scene, and that
   still becomes the first frame for any video model. Costs one image ($0.02–0.09) per scene
   plus the video, and opens the whole lineup except Seedance. It also produces a second,
   separately scorable result: did the image model keep the face before the video model
   touched it.

Identity can only be judged by Johanna. A side photo held back from the models gives a second
check on paths 2 and 3: does the invented profile match the real one.

## Proposed challenges (≤ 5 s, one video per model)

Text-to-video:

1. **The glass that won't break** — glass knocked off a table shatters on tile. Scored: one
   glass, breaks on impact, shards and water stay on the floor. (Test A failed it.)
2. **Newton's cradle** — five balls, the end ball is pulled and released. One ball swings out on
   the far side; the middle three stay still.
3. **Spinning quarter** — a quarter spun on a diner counter wobbles down and lands flat.
   Spin slows, wobble widens, it stops.
4. **Free throw** — one basketball, one arc, through the hoop, net moves. One ball throughout.
5. **Count to five** — a girl counts to five on her fingers, one raised per second. Fingers per
   count, five per hand.
6. **Five seconds of a station clock** — the second hand advances five ticks clockwise, the
   minute hand does not move. Ties to the 4:37 still challenge.
7. **Dominoes** — a line of twenty dominoes falls in order, none before the one behind it, none
   standing at the end.
8. **Behind the lamppost** — a man in a yellow raincoat walks behind a lamppost and comes out the
   other side. Same coat, same man, one of him.
9. **Typewriter** — a typewriter types RICHMOND; the letters appear on the paper in order and
   spelled correctly.
10. **Syrup on pancakes** — maple syrup poured on a stack runs down the sides; the stack stays a
    stack; syrup does not pass through.
11. **Fourth of July block party** — vague prompt, scored on an unprompted checklist (flag,
    grill, lawn chairs, sparklers, kids, cooler), as crawfish boil was for images.

Image-to-video (first frames from this week's image rounds, so both rounds can be shown
together):

12. **Kids jump off the dock** — first frame: a bare-feet-on-the-dock still. Thirty toes and
    three children through the jump.
13. **The hands let go** — first frame: an interlaced-hands still. Hands separate; the ring
    stays on her left ring finger.
14. **Play the chord** — first frame: a C-major-chord still. Fingers press C, E, G; keys move
    down.

"Me":

15. **Look over your shoulder** — front photo as first frame; turn head right. Scored against the
    held-back side photo.
16. **Boardwalk ride**, **ordering at a diner counter**, **throwing a first pitch** — reference
    or two-step path, front + side photos.

## What building it would take

- Two challenge types: `video` (prompt only) and `video-from-image` (one first-frame image, or
  front + side references). Per-challenge `duration` (default 5, clamped to the largest value
  each model supports at or below it — Veo gets 4), `resolution`, `aspect_ratio`,
  `generate_audio`.
- Catalog sync reads `GET /api/v1/videos/models` and stores durations, frame support,
  resolutions and `pricing_skus` per model, so the picker can drop models that can't run a
  challenge (Hailuo 2.3 under a 5 s cap; Seedance on a "me" challenge).
- `runVideoModel`: submit, write the job id to `Run.externalId` with status `queued`, poll,
  download, store the mp4 on S3 as a `video` artifact. A `pnpm video-poll` command collects
  anything outstanding after a crash, the way `batch-poll` does for batched text runs.
- Arena columns render `<video>` and show "rendering…" while a job is out. The dry run and the
  Run button price from `pricing_skus` × duration.

Sources: [OpenRouter video generation guide](https://openrouter.ai/docs/guides/overview/multimodal/video-generation),
[reference-to-video cookbook](https://openrouter.ai/docs/cookbook/video-generation/reference-to-video),
`GET https://openrouter.ai/api/v1/videos/models` (2026-10-06).

## Update, same night: built and first rounds

Video generation is built (`bf435e2`): benchmark `video-generation`, five 3-second challenges,
first rounds with Grok Imagine Video 1.5 Lite and Kling 3.0 Std on four of them. Completing all
five rounds with the ten-model preset: `batch-plans/video-generation-2026-10-06-complete.json`,
dry run ≤ $20.43 (≤ $4.49 per full round).

