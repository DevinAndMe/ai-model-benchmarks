# Session log 2026-10-13

## ScaleDown models (new on OpenRouter today)

Source: `frontend/openrouter-model-lineup-changes/20261013-0826.md` lists two new models,
`scaledown/summarize` and `scaledown/extract`.

- ScaleDown (scaledown.ai) builds small single-task models for compression, summarization,
  extraction and classification. The launch thread claims 15x lower cost, 63x faster and 5.1% more
  accurate than GPT-5.4 Mini. Those numbers are self-reported.
- OpenRouter pricing is $0.04/M input with $0 output. The only supported param is `max_tokens`
  (Summarize caps output at 4000 tokens), with a 1M context.
- Extract does not accept system messages. It needs `response_format` json_schema with
  `strict: false` (per the LiteLLM docs), so it would need plumbing before the app could run it.

### Probe (scratchpad script, direct OpenRouter calls)

Input: `[local path]` (2,112 words, 2,601 tokens).
- Run with no instruction: 338 output tokens, 6.5 s, $0.000104.
- Run with a system prompt asking for "about 150 words": 298 output tokens, 2.8 s, $0.000107.
  The summary came out about 190 words, so the length instruction was not followed.
- The output is plain text. OpenRouter unwraps ScaleDown's `{"summary": ...}`.
- Sending `temperature: 0.7` was silently accepted and ignored, so the app's normal request shape works.
- Both summaries cover the Euler/graph theory point and the "fewer humans understand it" point.
  Neither mentions the OpenAI Navier–Stokes example, the airplane example or the Apollo analogy.

## Transcript cleanup utility

Added `[local path]`
(+ `.md`), committed 30ae5ce in that repo. It produced `transcript-clean.md` / `transcript-clean.txt` next to
the ProfGioScarciotti transcript (3 chapters).

## Pending

- Decide whether to build a transcript-summary challenge (proposed in chat). Nothing has been built yet.
