# Session log 2026-12-01

## Amazon Ergo 1.0 (amazon/ergo-1.0)

User: "amazon/ergo-1.0 dropped! ... submit the cybertruck and umbrella challenges (NOT batch mode) ... check in with
me if there are any problems. we have to plan to do a round review where we compare the speed to other
mid-to-higher-end open weights models." Follow-up: "if it's not too expensive, then we'll do the rest and the
'10-pack challenges' too" (= rest of the 12-round coding set + Quick Ten python/tailwind/rust/aws).

- Catalog (synced 13:01, `frontend/openrouter-model-lineup-changes/20261201-1301.md`): open-weight agentic reasoning
  model, enterprise agent + software dev, MoE 1.1T total / 55B active. $1.00 in / $3.00 out per M, 1,049k ctx,
  131,072 max completion. Fits the coding set.
- Endpoints: one host, Amazon Bedrock (`amazon-bedrock/global`). Supported params: reasoning, include_reasoning,
  max_tokens, top_k, stop, reasoning_effort. No temperature -> OpenRouter drops the plans' 0.3.
- OpenRouter balance at start: $367.00 total - $354.95 used = $12.05.
- Rounds joined (same as every recent model): cybertruck-rally `b4d77d6c-ccbc-42e0-b9ec-dbf69c118e15` (56 models),
  umbrella-in-high-wind `8d40774d-4e59-4d6a-a0b2-03b1e5a86ba9` (41 models). The other 10 session ids of the
  12-round set are in `batch-plans/nex-n2.6-coding-part{1,2,3}-2026-11-10.json`.
- Plan: `frontend/batch-plans/ergo-1.0-shakedown-2026-12-01.json` (2 items, 131,072 cap, default reasoning,
  sync, retries 0, maxSpendUsd 1.0). Worst case $0.39 per item.
- Dry run: 1 model per item, v1.0 on both, worst case $0.79. Started in the background.
- Shakedown result (13:04-13:10), both `stop`, complete HTML pages with a closing explanation, Amazon Bedrock:
  - cybertruck-rally: 3m24s, 794 in / 63,793 out, 313 tok/s, $0.1922, 57,906 chars.
  - umbrella-in-high-wind: 2m23s, 441 in / 50,477 out, 353 tok/s, $0.1519, 36,215 chars.
  - Total $0.3440. Fastest tok/s of any open-weight run on either round (previous best ERNIE 5.5 Flash 349 / 316).
- Started coding-rest plan in the background (~13:15).
- Follow-up plans written and dry-run (NOT started; gated on the shakedown answering):
  - `batch-plans/ergo-1.0-coding-rest-2026-12-01.json`: the other 10 rounds (escalator, bird, slinky, 2 KB, cat,
    unicorn, stadium, tablecloth, hose, contradictory spec). Worst case $3.94 (10 x $0.39), maxSpendUsd 4.2.
    Versions resolve per session: 2 KB and cat v2.0, tablecloth v1.1, the rest v1.0. No version-up refusals.
  - `batch-plans/ergo-1.0-quick-ten-2026-12-01.json` (`pnpm composite-run`): python/tailwind/rust/aws, same
    sessions as glm-5.3-flash-quick-ten, host `amazon-bedrock/global`, temp 0.7 (dropped by Bedrock), 32,000 per
    answer. Uncapped worst case would be $2.88 per topic; maxUsdPerRun $0.75, plan ceiling $3.00.

### Speed comparison (user: compare speed with mid-to-higher-end open-weight models; runs may sit in different rounds)
- Cross-round reviews already exist: `src/lib/reviewHistory.ts` pulls entrants from any round that answered the same
  ChallengeVersion with the same input media, cap 12 entrants (MAX_REVIEW_ENTRANTS). The deck flags them
  `fromEarlierRound` with `ranAt`.
- The deck's speed slide (`src/app/review/[id]/ReviewDeck.tsx:1085`) plots `Run.durationMs` (wall time) only.
  Batch-API runs have durationMs null ("batch — not timed"), so batched columns can't be speed-compared.
- `Run.totalOutputTokens / durationMs` gives tok/s (reasoning included). Not on any slide yet.
- Open-weight runs on cybertruck/umbrella (huggingFaceId set), all synchronous, so all timed. Size peers of Ergo
  (1.1T/55B): Mistral Large 4 (1T-A52B), Muse Spark Open (816B-A42B), Nemotron 3 Ultra (550B-A55B), Beam 1.0
  (501B-A23B), Kimi K3.1 Pro. Others: Inkling, ERNIE 5.5 Flash preview, DeepSeek V4.1 Flash, GLM-5.3-Flash, Nex-N2.6.
  Cybertruck wall time / tok/s: Nemotron Ultra (BaseTen) 48 s / 234; Inkling 110 s / 116; Beam 118 s / 242;
  Mistral Large 4 146 s / 78; ERNIE 160 s / 349; Muse Spark Open 191 s / 97; DeepSeek V4.1 Flash 231 s / 276;
  GLM-5.3-Flash 549 s / 191; Kimi K3.1 Pro 674 s / 83; Nex 782 s / 106.
  These were recorded Aug.-Nov. on different hosts; ranAt belongs on screen.
