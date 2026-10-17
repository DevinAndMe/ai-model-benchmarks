# Talking points — Elorian Glimpse (2026-10-17)

This file is overwritten for each new model video.

Sources: Elorian's launch post (https://elorian.ai/blog/introducing-glimpse), the OpenRouter catalog entry
`elorian/glimpse` (synced 2026-10-17 08:02), and this repo's `dev.db`.

## What it is

- Elorian calls Glimpse "a new category of visual thinking model": a model that reasons about the physical world
  from images and video. It follows objects through motion and camera moves, works out how parts fit together, and
  predicts what happens next.
- Input: text, image and video. Output: text. 262k-token context, 256k output cap on OpenRouter.
- Built by a small team "with only a few hundred GPUs", post-trained on an open-weights base model. Elorian does
  not name the base model or give a parameter count; it says Glimpse is "substantially smaller and cheaper" than
  the frontier models it compares against.
- Elorian's claims about how it reasons:
  - It reasons in visual space, revisiting and refining internal visual representations while it thinks.
  - In its own agent harness it uses tools that write code, transform images and watch video, and it can spawn
    subagents that exchange text, images and internal representations.
  - Elorian's chat UI shows the model's visual scratch space: zooming into a region, rewatching a short interval at
    a higher frame rate, tracking one feature across time.
- Elorian says close inspection costs time and tokens, and names token efficiency as its next focus.

## Price

| Model | Input / M | Output / M | Glimpse is cheaper by |
|---|---|---|---|
| **Glimpse** | **$0.60** | **$3.00** | — |
| GPT-6 Astra | $10.00 | $50.00 | 94% |
| Claude Opus 5.5 | $4.00 | $20.00 | 85% |
| GPT-6.1 Sol | $2.00 | $10.00 | 70% |
| Gemini 3.8 Flash (introductory) | $0.75 | $3.75 | 20% |
| Gemini 3.8 Flash (OpenRouter today) | $0.825 | $4.125 | 27% |

Elorian's percentages check out against the prices it quotes. Gemini 3.8 Flash's introductory rate has since ended
on OpenRouter, so the gap there is now 27%.

## Elorian's benchmark table

All numbers are Elorian's, run at maximum effort with each model's native agent harness: Glimpse in its own,
the others with a code interpreter (Gemini 3.8 Flash with a video agent for video).

| Evaluation | What it measures | Glimpse | GPT-6 Astra | GPT-6.1 Sol | Opus 5.5 | Gemini 3.8 Flash |
|---|---|---|---|---|---|---|
| WGO Bench | robot manipulation events | **42.70** | 39.42 | 38.91 | 12.34 | 33.99 |
| ERQA | embodied spatial reasoning | 83.75 | 83.75 | 82.45 | 82.20 | 81.20 |
| CharXiv-R | scientific chart reasoning | 92.90 | 92.10 | 92.60 | **93.40** | 91.80 |
| UGC-VideoCap | short-form video captions | **82.66** | 80.32 | 80.41 | 76.35 | 78.33 |
| FSC-147 | open-vocabulary counting | **83.36** | 82.02 | 82.69 | 73.78 | 67.06 |
| BabyVision | fine-grained visual reasoning | 95.36 | **97.68** | 97.16 | — | 83.25 |
| HSS | scene understanding | 46.36 | **53.6** | 46.6 | 49.81 | 41.6 |
| DREAM-1K | dense video captions | 76.04 | **79.05** | 77.93 | 72.05 | 70.00 |
| TOMATO | fine-grained temporal reasoning | 93.60 | **96.02** | 89.02 | 72.44 | 83.02 |
| Video-MME v2 (subtitles) | long-video rubric | 56.68 | 64.06 | **65.27** | — | 59.58 |
| E.T. Bench | event understanding | **63.55** | — | 59.79 | — | 63.45 |
| CountQA | product-image counting | 82.66 | **86.42** | **86.42** | 82.20 | 81.09 |

- Glimpse beats GPT-6 Astra on 4 of these 12 (WGO, CharXiv-R, UGC-VideoCap, FSC-147), ties it on ERQA, and trails
  it on 6. E.T. Bench has no Astra number.
- On CharXiv-R, Opus 5.5 scores highest (93.40).
- Opus 5.5 scores 12.34 on WGO Bench, against 33.99–42.70 for the other four.

## Elorian's worked examples

- **Slowing train:** the model follows one window edge from 2.2 s to 5.13 s, sees it move less between equal time
  steps, and answers "decelerating."
- **Two birds and a camera move:** the model watches at 8 fps, then rewatches 4.3–5.2 s at about 14 fps to decide
  whether a jump is a cut or a pan (a pan), and keeps the two birds distinct throughout.
- **Tractor tire:** three women lift a tire; asked who is at risk if one loses her grip, the reference answer says
  the raised edge pivots on the grounded edge and swings back toward the woman in the striped top. Elorian labels
  this a reviewed reference answer, not a recorded model trace.

## How this channel tests it

These rounds call Glimpse through OpenRouter with no tools: no code interpreter, no image transforms, no subagents.
Elorian's table was run with its own harness. The rounds measure the model on a plain API call.

Plan `frontend/batch-plans/elorian-glimpse-2026-10-17-vision.json` adds Glimpse to five recorded rounds (worst case
$0.57; running as of 2026-10-17 08:07):

| Round | Input | Models already in it | Includes |
|---|---|---|---|
| car-identification | parking-lot frame: make, model, year, used price | 18 | Opus 5.5, GPT-6.1 Sol, Gemini 3.8 Flash, Grok 4.7 |
| the-scroll-test | Twitch thumbnail frame | 14 | GPT-6.1 Sol, Gemini 3.8 Flash, Grok 4.7 |
| where-was-this | geolocation from a frame | 16 | Opus 5.5, GPT-6.1 Sol, Gemini 3.8 Flash, Grok 4.7 |
| stream-audit-consultant | Twitch clip | 2 | GLM 5.3 Flash, Qwen3.8 Flash |
| gameplay-autopsy | gameplay clip | 6 | August models only (Gemini 3.6 Flash, Muse Spark 1.1, …) |

- The three still-image rounds hold three of the four models in Elorian's table. GPT-6 Astra is in none of the five.
- The two clip rounds are thin: the only clip comparisons available today are against two small models and an
  August lineup. Video is what Elorian claims most strongly, so the clip challenges below are where a video would
  have the most to show.

Results (2026-10-17, all served by Together, $0.2569 total):

| Round | Finish | Output tokens | Answer (chars) | Cost |
|---|---|---|---|---|
| car-identification | stop | 7,879 | 2,964 | $0.0245 |
| the-scroll-test | stop | 5,235 | 2,756 | $0.0163 |
| where-was-this | **length** | 48,000 | **0** | $0.1533 |
| stream-audit-consultant (clip) | stop | 4,464 | 1,802 | $0.0287 |
| gameplay-autopsy (clip) | stop | 6,861 | 1,477 | $0.0341 |

- where-was-this: Glimpse spent the round's full 48,000-token budget reasoning and returned no answer. The other
  15 models in that round finished within it; the most any of them used was Grok 4.7's 32,809. Elorian's launch
  post says close inspection "takes time, and tokens" and names token efficiency as its next focus.
- Clips arrived as video: Glimpse's input was 25,441 and 22,599 tokens, about the same as Qwen3.8 Flash on the same
  clip. On gameplay-autopsy it named Cyberpunk 2077 from the HUD and described the drive by timestamp.

## Challenges still to set up

Seven vision-clip challenges are written and have never run. Each needs a clip, chosen when the round starts in
the Arena. The first five test the abilities Elorian claims for Glimpse.

| Challenge | What it asks | Glimpse claim it tests | Clip needed | Answer key |
|---|---|---|---|---|
| **count-the-cuts** | how many shots, with a shot list | dense rewatching; cut vs. pan (bird example) | a few seconds of fast-edited video | count the cuts yourself first |
| **what-happens-next** | two-second prediction and a fault call | "predict what happens next" (tire example) | dashcam or street footage cut before the outcome | the footage after the cut |
| **the-line-call** | what happened and which frame proves it | following an event to the moment that decides it | sport, ideally a close call | the broadcast's replay or the official call |
| **how-was-it-done** | how a sleight-of-hand move works | events in frames a sparse sampler skips | close-up sleight of hand | the magician's own reveal, where one exists |
| **real-or-generated** | footage or model output, with a timestamped tell | fine-grained temporal reasoning | real footage or a generated clip | known; the clips from this channel's own `video-generation` rounds (9 runs) are a generated source |
| who-is-this-for | which generation a clip lands with | — | any short social clip | judgment call, no key |
| the-planted-heckler | is this viral moment staged | — | the clip the stream audit runs on | judgment call |

Two of Elorian's claims have no challenge yet:

- **Speed trend** (the train example): is the subject speeding up, slowing down or steady. A railfan clip of a train
  arriving at a platform is the direct equivalent, and the railfan channel's description gives the station.
- **Open-vocabulary counting** (FSC-147, where Glimpse leads): count the objects in a still frame against a known
  number. `dozen-eggs-carton-count` is an image-generation challenge, so it does not cover this.

Cost: clip rounds so far averaged under $0.015 per model. A clip round with about 10 models, Glimpse included,
would cost roughly $0.10–0.50 at the token counts seen so far.
