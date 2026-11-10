# Session log — 2026-11-10

## 07:02 db:sync-models follow-up

- Sync added one model: `nex-agi/nex-n2.6` (lineup file
  `frontend/openrouter-model-lineup-changes/20261110-0702.md`).
- The preset audit suggested `anthropic/claude-fable-5.2` as a replacement for
  `anthropic/claude-opus-5.5` in text/vision. User: never suggest Fable as a
  default — too expensive, too many tokens.
  - Cause: the old claude-opus-5 pin that kept Fable out was dated; Fable 5.2
    (listed 2026-11-09) reopened it.
  - Fix: `NEVER_SUGGEST` regex list in `frontend/scripts/presetFreshness.ts`,
    checked in `isCandidate()`. Excludes `anthropic/claude-fable*` from every
    suggestion, permanently, with no date.
  - `pnpm check-presets` after the fix: only the clip-lineup item remains
    (`z-ai/glm-5.3-flash` → `z-ai/glm-5.3-flashx-legal`). Not acted on.

## Nex-N2.6 look-up

- Catalog row: GLM-5.3-Flash fine-tune, ~321B params, agentic (computer use,
  coding, tools). Input text+image (no video, unlike its GLM base), 262k ctx,
  $0.12 in / $0.40 out per M (base GLM 5.3 Flash: $0.15 / $0.50), one provider
  (Nex AGI). Default temp 0.7. HF card `nex-agi/Nex-N2.6` returns 401 (gated).
- No runs recorded yet. Pending: user's decision on whether to run it.
