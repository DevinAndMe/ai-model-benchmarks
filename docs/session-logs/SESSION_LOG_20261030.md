# Session log 2026-10-30

## Galloway couple gravestone (image challenge)

- Request: add an image-generation challenge, prompt given verbatim by the user:
  "a withered gravestone, of a couple born in the late 1800's and died around 1960/1970. Laura and Herbert Galloway."
- Location: `frontend/challenge-defs/visual-generation.json` (benchmark `visual-generation`), prompt at
  `frontend/challenge-defs/prompts/galloway-couple-gravestone.md`. The prompt is kept verbatim ("withered", "1800's").
- Slug `galloway-couple-gravestone`, category `world-knowledge`, budgets 16000 / 32000 like its siblings, private.
- Scoring: name spelling, two-person layout, birth 1880–1899, death 1955–1975, per-name consistency,
  range text carved literally = miss, weathering with legible lettering.
- `pnpm check-prompt-drift visual-generation.json` before: 16 ok, no drift.
- `pnpm create-challenges challenge-defs/visual-generation.json`: created v1.0 (private). Drift check after: 17 ok.
- Pending: no runs yet. No batch plan written.
