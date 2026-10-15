# Talking points — Meta Muse Spark Open (2026-10-15)

This file is overwritten for each new model video.

Sources: Meta's launch post as quoted by 9to5Mac
(https://9to5mac.com/2026/10/15/meta-launches-new-muse-spark-open-model-optimized-to-run-on-mac-studio/),
the OpenRouter catalog entry `meta/muse-spark-open` (synced 2026-10-15 14:25), and this repo's `dev.db`.

## What it is

- Open-weight mixture-of-experts model: 816B total parameters, 42B active per token, 1M-token context.
  Weights are on Hugging Face as `meta-models/Muse-Spark-Open-816B-A42B`.
- Input: text, image, video, file and audio. Output: text. Meta calls it natively multimodal.
- Meta's positioning: built for coding and agentic work, "the most capable US open-weight model to date."
  That is Meta's own claim; no independent scores were published at launch.
- OpenRouter price: $1.25 per million input tokens, $4.25 per million output tokens.

## How it differs from the Muse models already in this channel's rounds

| Model | Weights | OpenRouter price (in / out per M) | Notes from the catalog |
|---|---|---|---|
| Muse Spark 1.1 / 1.2 / 1.3 | Closed, hosted only | $1.25 / $4.25 | Parameter count not listed |
| Muse Glimmer 30B | Open, dense 30B | $0.30 / $1.20 | Distilled from Muse Spark; 131k context, 16k output cap on OpenRouter |
| Muse Wonder (Oct 12) | Closed | $4.00 / $20.00 | Meta's frontier reasoning model |
| **Muse Spark Open** | **Open, 816B MoE** | **$1.25 / $4.25** | 1M context, 943k output cap |

- Muse Spark Open costs exactly what Muse Spark 1.3 costs on OpenRouter, so a head-to-head on the same rounds
  compares quality at an identical price.
- Until today, Meta's open Muse model was the 30B Glimmer. Spark Open is 27 times its total size.
- Meta has not said whether Spark Open shares weights with Spark 1.3. The catalog lists more sampling controls
  for it (seed, stop, logprobs, min_p, frequency and presence penalty), which hosted Spark 1.3 does not expose.

## The Mac Studio angle

- Meta and Apple tuned the model for MLX, Apple's open-source array framework for Apple silicon.
- One Mac Studio with M5 Ultra gives the GPU up to 512 GB of unified memory. Meta's setup links two of them,
  1 TB total, to hold the whole model. "Runs on a Mac Studio" means two Mac Studios.
- Memory math: 816B parameters take about 816 GB at 8 bits per weight and about 408 GB at 4 bits.
  The 8-bit version needs both machines; a 4-bit version would fit in one 512 GB machine with little room left
  for the 1M-token context cache.
- Speed ceiling from bandwidth: each token reads the 42B active parameters. At 1.2 TB/s, that caps generation at
  roughly 28 tokens per second at 8 bits and roughly 57 at 4 bits, before any overhead. These are upper bounds
  computed from Meta's numbers, not measurements.
- Meta's on-device demos: shipping iOS bug fixes and features to Ice Cubes, an open-source Mastodon client,
  through a full build, and driving DaVinci Resolve end to end, reviewing footage frame by frame and cropping
  the best moments to vertical.

## Apple and Meta

- The two companies have fought for years over App Tracking Transparency, which cut into Meta's ad targeting
  on iPhone starting in 2021.
- Meta AI chief Alexandr Wang told Axios the companies had worked together for several months and that he is
  "excited for mommy and daddy to be playing nice again." He credited Daniel Gross, a former Apple executive,
  with bringing them together.

## Same-day context

- NVIDIA released Nemotron 3.5 Super VL, also an open US model, on the same day: 120B total / 12B active,
  $0.15 in / $0.50 out on OpenRouter, so Spark Open's output tokens cost 8.5 times as much.
- Nemotron 3.5 Super VL has already finished all 8 coding rounds in this channel (8 of 8 completed,
  16k–32k output tokens per run), so the two open models can be compared directly.

## What the coding rounds will show

- The batch plan (`frontend/batch-plans/muse-spark-open-2026-10-15-coding.json`) adds Spark Open to the same
  8 coding rounds that Gemini 4 Argon, Muse Wonder, Nemotron 3.5 Super VL and Claude Haiku 5.5 joined:
  spinning-cat-meme, escalator-reversal-disaster, umbrella-in-high-wind, cybertruck-rally,
  bird-breakdance-animation, two-kilobyte-wonder, neon-unicorn-frappuccino, drop-the-slinky.
- Worst case $4.36 for all 8 at a 128k-token cap. At the 8k–21k output tokens earlier Muse models used in these
  rounds, the expected cost is $0.04–$0.09 per round.
- Earlier Muse results in these rounds, for reference:
  - Muse Wonder completed all 8, using 8k–16k output tokens and $1.93 in total.
  - Muse Spark 1.2 and 1.3 appear in only 2 of the 8 rounds (cybertruck-rally and two-kilobyte-wonder).
    On cybertruck-rally, Spark 1.3's first attempt failed with an error and its second took 547 seconds.
- Meta's launch claims are about multi-step agentic work. These rounds are single-shot "write the whole thing"
  coding prompts, so they test first-attempt accuracy, which is one of the claims in Meta's catalog description.
