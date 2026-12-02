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
- Started coding-rest plan in the background (~13:15). Per item so far: escalator stop 3m16s $0.2230; bird stop
  1m50s $0.1298; slinky stop 3m33s $0.2434 (80,854 out, 14,810-char page, mostly reasoning); 2 KB stop 1m55s
  $0.1514 (1,977 bytes by its own ledger; no </html>, allowed by the format).
- Round Reviews (user asked to see the speed slides for cybertruck and umbrella). Fired sync with
  `pnpm review-rounds`, default coding judge openai/gpt-6.1-terra-pro ($1/$5, reviewMaxTokens 64,000):
  - `review-plans/ergo-1.0-open-weights-cybertruck-2026-12-01.json`: 12 focus models (Ergo, Kimi K3.1 Pro, Muse
    Spark Open, Inkling, Nemotron 3 Ultra, Mistral Large 4, Beam 1.0, ERNIE 5.5 Flash preview, DeepSeek V4.1
    Flash, GLM-5.3-Flash, Nex-N2.6, MiniMax M3).
  - `review-plans/ergo-1.0-open-weights-umbrella-2026-12-01.json`: 11 (same minus MiniMax M3, DeepSeek 1017 in
    place of V4.1 Flash).
  - Left out: Qwen3.8 2.4T (finish error), DeepSeek 1017 on cybertruck (length), Hy4 (looping), small/free models.
  - Worst case ~$0.56 per review (140k in + 64k out + 1.6x pro hidden input), $1.12 both.
    Oct. 28 4-entrant reviews cost $0.10-$0.16.
  - Fired while coding-rest batch-run was still running (two processes on dev.db; same overlap as a dev server).
  - Results: both completed. Decks: title, speed, spend, quote, quote, defects, podium, verdict.
    - cybertruck `cmx510r0u0000fgungk51v1l0`: $0.6431, 189 s, 401,466 in / 11,397 out.
    - umbrella `cmx514unn0000k4unhfmdt8ar`: $0.5548, 199 s, 347,678 in / 11,049 out.
    - Total $1.20, over the $1.12 quote. The estimate assumed ~140k prompt tokens; the pro judge billed 401k in
      on 12 entrants (Oct. 28: 90k-153k in on 4 entrants). Pro-mode input billing scales with the prompt, not only
      with the output.
  - Speed slide (wall time) ranks Ergo 7th of 12 on cybertruck (203 s) and 4th of 11 on umbrella (143 s). By tok/s
    Ergo is 1st in both decks (313 and 353), and it writes 4-6x the tokens of the fastest wall-time entrants
    (Nemotron 3 Ultra 11k, Mistral Large 4 9-11k vs Ergo 50-64k). The deck has no tok/s chart.
- Coding rest continued: cat stop 2m28s $0.1596; unicorn stop 3m36s $0.2378; stadium stop 1m55s $0.1468;
  tablecloth stop 3m22s $0.2542; hose stop 2m39s $0.2119; contradictory spec stop 3m53s $0.2070 (71,999 chars).
- Coding rest plan finished: 10 rounds, $1.96, 29m20s. All 12 Ergo coding runs `stop` with a closing </html>
  (2 KB excepted by format). Ergo coding total $2.31.
- Started Quick Ten (`pnpm composite-run batch-plans/ergo-1.0-quick-ten-2026-12-01.json --yes`).
- Quick Ten done 13:40-13:43: 4 x 30 answers, 0 empty, 0 cut off, 0 unanswered. $0.64 total.
  python $0.28 76 s (86,440 reasoning tok); tailwind $0.0667 29 s; rust $0.22 58 s; aws $0.0753 28 s.
- Grading (`pnpm check-composite <slug> --new --write`, one topic at a time; CPU 28%, 42.6 GB free before):
  - tailwind 100.0% (10 of 10 questions, 3 of 3 takes each), written.
  - aws 100.0%, written. Only GLM-5.3-Flash and Muse Spark Open also have 100 on aws.
  - python and rust NOT graded: Docker Desktop is not running ("Docker image python:3.13-slim is not available").
    Pending: start Docker Desktop, then `pnpm check-composite python-quick-ten --new --write` and the same for rust.
  - User started Docker Desktop. python 96.7% (add_months 2 of 3 takes, rest 3 of 3), rust 100.0%. Both written.
  - Quick Ten average 99.2 (100 / 100 / 96.7 / 100), 188 s over the four topics, $0.64. Peers' averages:
    Muse Spark Open 99.2 ($1.56, 497 s), ERNIE 5.5 Flash free 97.5, GLM-5.3-Flash 94.2, Nex-N2.6 94.2,
    Nemotron 3 Ultra free 93.4, Inkling 91.7, Beam 1.0 91.7.
  - No Round Review on Quick Ten (mechanically graded, no judge). The "excellent" label the user saw on aws is
    the UI label for the 100 score.
- Spend today: shakedown $0.34 + coding rest $1.96 + reviews $1.20 + Quick Ten $0.64 = $4.14.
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
