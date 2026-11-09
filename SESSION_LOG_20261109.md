# Session log — 2026-11-09

## Muse Ember vs. Crouton Alpha

`meta/muse-ember` appeared in the 13:44 sync (`frontend/openrouter-model-lineup-changes/20261109-1344.md`):
$0.10 in / $0.50 out per M, 1,048,576 context, 943,718 output, audio + video input. Its description matches
Crouton Alpha's ("work agents repeat all day"). `stealth/crouton-alpha` is still live as of that sync
(availableOnOpenRouter=1). No source found that links the two (web search 2026-11-09). OpenRouter's compare
page shows Ember at a median 204 tok/s and Crouton at 11 tok/s.

Ember endpoints: Meta only, at the catalog price (`/api/v1/models/meta/muse-ember/endpoints`).

Plan: `frontend/batch-plans/muse-ember-crouton-plans-2026-11-09.json`, built from the five 11-03 Crouton plans.
- 3 fingerprint rounds (take 1, temp 1.0, 16k), 14 coding rounds extended at default, 14 own rounds at effort=max.
- Johanna's limit: $0.50 total. maxTokens 16,000 on every item (Crouton used 628,000). Crouton's outputs:
  default 117–6,308 tokens, max 761–9,581. She suggested 10k. 16k was chosen so the 9,581 one wouldn't
  nearly clip, and the plan's worst case is $0.25 even if every run hits the cap. maxSpendUsd 0.30.
- Dry run: worst case ≤ $0.2500 for 31 runs.

Comparisons to make afterward: reasoning-summary format (gerunds joined with no spaces), visible chars per
output token (Crouton 3.89, Wonder 2.96), reported vs. billed reasoning tokens, fingerprint nearest neighbor,
finishReason 'length' count.

### Run result, stopped at item 19 of 31 (14:04)

- Fingerprints (3): answered, 637–936 reasoning tokens each, $0.0004–0.0006.
- Coding at default (14): 13 of 14 spent 15,998 reasoning tokens and returned an **empty answer**,
  finishReason `length`, status `completed`. Only the-contradictory-spec answered (13,470 reasoning, 8,175-char answer).
- Max (escalator-reversal-disaster): empty too, same 15,998 reasoning. Stopped the batch there.
- TaskStop left three batch-run node processes alive (PIDs 22908, 23236, 2188); killed them by hand.
- dropped-garden-hose-whip max run (`cmw9mrtrn0011osunxyxdvcm9`) was in flight when killed; marked
  `failed` in dev.db after backing up to `[local path]`.
  It may still have been billed (~$0.008).
- Recorded spend: 19 runs, $0.124. Ceiling to $0.50 left: ~$0.37.

Finding: Ember reports and bills its reasoning (15,998 tokens), where Crouton reported 53–289 on the same
rounds and still answered within 2k–9.6k total output. So either Crouton hid its thinking from the
token count (free model, nothing billed), or the two models differ. Reasoning summaries use the same format
(gerund sentences joined with no spaces), but that format is shared by Wonder and Spark 1.2/1.3.

Pending: Johanna decides the re-run cap and whether to delete the 14 empty Ember columns before re-running
(re-adding Ember to those rounds needs --force and would leave a duplicate column).
