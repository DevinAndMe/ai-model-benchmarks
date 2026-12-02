# Session log — 2026-10-06

Request: batch plans for `mistralai/mistral-large-4-0` (listed 10-06, text+image in,
$0.68/$2.09 per M, max out 262,144, no `reasoning` param → effort dropped).

## Log

### Batch plans

- Round ids from dev.db (Run grouped by arenaSessionId, version vs live checked).
- `batch-plans/mistral-large-4-2026-10-06-coding.json`: the seven Pareto/GPT-6.1 Sol Pro
  coding rounds + drop-the-slinky, Mistral only, maxTokens 250000. Dry run: 8 × 1 model,
  ≤ $4.18. Mistral is under the $3/M batch gate, so it runs synchronously.
- `batch-plans/mistral-large-4-2026-10-06-rest.json`: 19 items, dry run ≤ $9.50 for 49 runs.
  - 5 new rounds for the 10-05 challenges (exactly-fifty, the-performance-review,
    are-you-sure, no-letter-e, the-acrostic-sonnet), lineup Mistral + opus-5.5 +
    gpt-6.1-sol + grok-4.7 + gemini-3.8-flash, batchApi true per item, challenge budgets.
    Only opus-5.5 and gemini-3.8-flash have `:batch` rows; gpt-6.1-sol and grok-4.7 run sync.
  - are-you-sure: batch-run sends turn 1 only; then `pnpm send-followups are-you-sure
    --temperature 0.3` (batch-run default temp is 0.3, send-followups default 0.7).
  - Vision (sync; the batch endpoint is text-only): car-identification 4f8d3328,
    the-scroll-test 37ae75c5, where-was-this 5030db0e, each with Mistral + whichever of
    the four comparators the round lacks.
  - Mistral-only extends: name-100-women, found-footage, labubu, email, translate-video-titles,
    its-never-lupus, drug-interaction-desk, homeowner-help-center-batch, and three older
    coding rounds (last-one-standing, a-hundred-thousand, ship-it-in-1998).
  - Skipped: rounds whose challenge was versioned up (atomic-bandit, same-soldier,
    worth-a-click, read-the-room), vision-clip (video, Mistral takes images only),
    three-takes-flooded-library (sampler).
- Python on Windows writes cp1252 by default: the first write garbled `·`/`—`; re-encoded
  as UTF-8 and re-verified.

## Pending

- Johanna reviews/trims the rest plan, then submits both.

### 503 during the rest-plan batch run: credits or not? (afternoon)

Question: did the 503 near the end of the recorded run mean OpenRouter credits ran out, and
does the UI say so when they do.

Evidence (dev.db `Run` rows from 2026-10-06 + `frontend/data/batch-runs/mistral-large-4-2026-10-06-rest.json`):
- 14:40 UTC, the-scroll-test + where-was-this: Opus/GPT/Grok/Gemini columns failed **402**,
  two texts: "This request would exceed your available credits given your current in-flight
  requests" and "requires more credits, or fewer max_tokens … can only afford 39348". Batch-run
  printed "Out of credits (402)"; the retries completed.
- 14:55 + 14:56, the-email-you-dont-want-to-send (session f73d02f0): **503**, upstream text
  "Mistral (503): Service unavailable." Provider outage, not credits: OpenRouter checks the
  balance before routing (that's the 402), and Mistral runs completed at 14:54 and 14:58.
- 15:04–15:07, last-one-standing (session 8b2f0b0b): three Mistral attempts failed "terminated"
  (undici: connection closed mid-body) after 82–205 s.
- Both rounds still lack a Mistral column.
- Balance now (GET /api/v1/credits): $229.50 bought, $229.28 used → **$0.22 left**.

Gaps found: a reopened Arena round showed the raw first line ("402 This request …") instead of
friendlyError's copy; the 402 copy didn't distinguish the in-flight reservation case; a credit
error arriving as a 200-with-error payload (non-numeric code → 502 stand-in) would read as
"provider error, usually transient"; 5xx headline dropped the provider's name.

Changes:
- `arenaShared.ts`: `creditError()` checked before the status switch in `friendlyError` (text-matched,
  so a 200-with-error credit failure is caught too); separate copy for the in-flight reservation
  402 and the "can only afford N" 402. ≥500 headline leads with the provider's line when present.
  Bare `terminated` → "Connection closed mid-response".
- `openrouter.ts`: `storedRunErrorStatus()` (externalMeta.status, else leading NNN of errorMessage).
- `arena/page.tsx`: restored failed columns headline via `friendlyError` (previously the raw first line).
- Arena doc entry for friendlyError updated.
- Verified with a scratch tsx script over all 11 failed rows from today: 402s → credit copy,
  503s → "Mistral (503): Service unavailable — provider-side…", terminated → dropped-connection copy.
  tsc + eslint clean. Dev server was not running, so not checked in the browser.

Pending:
- Add credits ($0.22 left) before anything else runs.
- Re-run Mistral on the-email-you-dont-want-to-send (f73d02f0) and last-one-standing (8b2f0b0b).

### Nano Banana 2.1 vs 2.0 — image challenge proposals (evening)

Request: 10–20 new image-generation challenges to compare `google/gemini-nano-banana-2.1`
(listed 10-06) with Nano Banana 2 (`google/gemini-3.1-flash-image`), then a batch plan.

Facts gathered:
- Live OpenRouter: `google/gemini-nano-banana-2.1`, text+image → text+image, prompt $1.50/M,
  completion $7.50/M, image_output $30/M (NB2: $0.50 / $3 / $60). Reasoning efforts
  `minimal` (default) and `high`. Johanna ran `pnpm db:sync-models`; row confirmed in dev.db.
- Recorded NB2 cost per image run: $0.068 (3 runs). NB Pro $0.026–$0.14, NB2 Lite $0.034.
- Existing visual-generation challenges: 7 public (sunset, MLK/Jefferson middle school,
  hedge-fund CFO ×2, conditioner bottle, robot illustration) + 3 private image-in
  (cat-on-the-sofa, sign-on-the-door, stand-in-the-parking-lot). Defs in
  `frontend/challenge-defs/visual-generation.json`, prompts in `challenge-defs/prompts/`.
- Credits were $0.22 at last check (see above) — top up before running.

Proposed 18 challenges (in chat): count-off fingers, dock toes, interlaced hands + ring,
C-major chord on piano, clock at 4:37, bicycle side view, soccer ball, chess starting
position, wine glass to the brim, tipped glass water level, Phoenix noon shadow, dozen eggs,
tic-tac-toe X wins, no-people beach (negation), horse riding astronaut, crawfish boil
(vague prompt), diner specials board (exact text), US map 48 states.

Pending: Johanna picks; then write defs + prompts, seed, sync models, write batch plan.

#### Reconstructed after the power outage (written 10-06, late evening)

The log stopped at "Johanna picks"; the working tree shows what happened next:
- 13 of the 18 picked: bare-feet-on-the-dock, interlaced-hands-wedding-ring,
  c-major-chord-on-piano, train-station-clock-at-437, classic-soccer-ball-pattern,
  wine-glass-full-to-brim, noon-shadow-in-phoenix, dozen-eggs-carton-count,
  empty-beach-at-sunset, horse-riding-an-astronaut, louisiana-backyard-crawfish-boil,
  contiguous-us-states-map, diner-specials-board-text. Defs appended to
  `challenge-defs/visual-generation.json`, prompts in `challenge-defs/prompts/<slug>.md`.
  Not built: count-off fingers, bicycle, chess, tipped glass, tic-tac-toe.
- Seeded: the smoke round below resolved the challenge at v1.0.
- `scripts/batch-run.ts`: the still-image check let `kind === null` through, for prompt-only
  image generation (input optional).
- `batch-plans/nano-banana-2.1-2026-10-06-smoke.json`: NB 2.1 + FLUX.3 Image on the 4:37 clock,
  ≤ $0.20. `batch-plans/nano-banana-2.1-2026-10-06.json`: 17 items, ≤ $6 — extend the smoke
  round with NB 2 / Seedream 5.0 Pro / FLUX.2 Klein 4B, 12 new five-model rounds, and NB 2.1
  at `high` effort as one-model rounds on piano, clock, soccer ball, US map.
- Smoke ran 17:12 UTC, session `4361c699-f9a3-40be-8363-5733e54751f5`: both columns **402**
  (balance was $0.22). Nothing else ran.

### After the outage

- Johanna added credits: GET /api/v1/credits → $244.50 bought, $229.28 used, **$15.22 left**.
- Smoke repair: changed the smoke plan's item to `extendSession 4361c699… add [NB 2.1, FLUX.3]`
  so the existing round is completed (a `challenge` item would have opened a second round).
  Ran: NB 2.1 ✓ 11 s $0.0369, FLUX.3 Image ✓ 44 s $0.0240. Both stored a real image
  (1200×896 JPEG, 1024×1024 PNG); neither drew 10:10. Failed 402s from 17:12 stay in the round.
- Main plan dry run: 17 items, 67 runs, worst case ≤ $2.55. Started for real (background).
- Mistral repair: `batch-plans/mistral-large-4-2026-10-06-repair.json` (extend f73d02f0 and
  8b2f0b0b with Mistral; last-one-standing keeps maxTokens 120000). Dry run ≤ $0.30.
  Ran: email ✓ 7 s $0.0010 (1,497-char answer), last-one-standing ✓ 6m02s $0.0345
  (51,020 chars). Both rounds now have a Mistral column.
- Main plan in progress. The dry-run ceiling is below the actual cost for image rounds: bare-feet
  cost $0.2315 against "≤ $0.1682" (Seedream 5.0 Pro $0.090/image, NB 2 $0.067/image).
  Projected total ≈ $3.30; the plan's maxSpendUsd $6 is still the hard cap. Cause of the
  under-estimate not yet looked at (likely flat per-image pricing not in the token-based estimate).
- Main plan finished: 17 rounds, 67 runs, **$3.08**, 24 min (dry run said ≤ $2.55; maxSpendUsd
  $6 not reached). FLUX.3 Image failed three times ("fetch failed" ×2 on interlaced-hands and
  soccer-ball, 503 on empty-beach); each retry succeeded.
- DB check: 66 of 67 completed runs stored one image. The exception was NB 2.1 at `high` on
  contiguous-us-states-map (session f8aa633e): finish_reason `length` / native `MAX_TOKENS` at
  1,289 reasoning tokens, 0 image tokens, 58 s, $0.00975, though max_tokens on the wire was
  16,000 (catalog cap 58,982). batch-run printed ✓ because status is `completed`. The other three
  high-effort runs used 2,376–2,923 tokens and produced images.
- Repair: `batch-plans/nano-banana-2.1-2026-10-06-map-repair.json` (extend f8aa633e, effort high):
  ✓ 18 s $0.0406, `stop`, 2,343 tokens, 1 image. The empty first attempt stays in the round.
- Balance after everything: **$12.04**.

Pending:
- batch-run reports a completed image-generation run with zero images as ✓; it should flag it.
- Dry-run ceiling under-estimates image rounds by ~27% (cause not investigated).
- Johanna reviews the 13 image rounds in the Arena and publishes the ones to keep.

### Image-run integrity, dry-run estimate, video generation research (late evening)

Request: (1) batch-run must fail an image run that returned no image, or re-fetch it when the
result was interrupted; (2) why the dry run under-estimated image rounds; (3) research
text-to-video and image-to-video categories on OpenRouter (new: `x-ai/grok-imagine-video-1.5-lite`):
models, prices, minimum durations, how many reference images, a "me from front/side photos"
challenge. Budget: up to $1 of test spend. Decision on real runs comes after the cost picture.

#### (1) Image runs without an image now fail

- `persistFirstTurn` (runExecution.ts): reads the run's challenge type; an `image` challenge with
  zero stored images is written `failed` with the reason ("No image returned (finish_reason
  length, 1,289 output tokens, 1,289 of them reasoning)."). Turn, tokens, cost kept. Returns
  `missingImage`; executeRun returns a failed outcome (code `no_image`) so batch-run prints ✗ and
  retries; stream route sends an error event; settleRunFromBatch returns ok:false.
- S3 upload: `storeImageArtifact` retries 3× (2 s, 4 s). Still failing → image source written to
  `data/unstored-images/<runId>.json` (gitignored), run failed with that path in the message.
  `pnpm reupload-images [--dry-run]` uploads, drops the "Image upload failed" placeholder,
  marks the run completed.
- Sync image calls cannot be re-fetched after a crash mid-call: OpenRouter returns the image only
  in the response. The batch-run reaper marks such rows failed after an hour, as before.
- Arena: a failed column now shows the ReasoningPanel too (live: POST /api/runs failure body
  carries runId + latestReasoning; restored: reasoningChars).
- DB backup `[local path]`. Scan for completed image runs
  without an image: 1 hit (cmuwyx8ns005l18unue9e6ll3, the NB 2.1 US map) → set failed.
- Tested with fake results on throwaway rows: no image → failed; bad source → failed + file,
  then reupload-images → completed with image; good PNG → completed. Rows deleted. tsc + eslint clean.

#### (2) Why the dry run under-estimated image rounds — fixed

- Cause: estimate = prompt × promptTokens + completion × maxTokens. Image output is billed on
  `image_output`, which it never read. Flux/Seedream list prompt/completion "0" → estimated $0
  and not flagged unpriced. Per-run estimate vs billed: FLUX.3 $0 / $0.024, Klein $0 / $0.014,
  Seedream $0 / $0.090, NB 2 $0.048 / $0.067, NB 2.1 $0.12 / $0.036.
- Catalog/list prices don't predict the bill either: `GET /api/v1/images/models/<id>/endpoints`
  lists FLUX.3 at $0.041–$0.607 per image by resolution (billed $0.024), Seedream $0.045 default
  / $0.09 high-res (billed $0.09).
- Fix: `imageRunWorstCaseUsd` (arenaShared.ts), used by batch-run's estimateItem and the Arena's
  Run-button ceiling. Images endpoint → max billed per run here (history), else image_output ×
  16,384. Chat path → token ceiling + image_output × max reported image tokens (else 2,000), never
  below max billed. History: `src/lib/imageRunHistory.ts` (raw SQL with json_extract; Turn.rawResponse
  totals ~150 MB on image runs). /api/admin/models attaches it when outputModality=image.
- Re-estimate of the same 16 runnable items: ≤ $0.397 per five-model round (billed $0.231),
  ≤ $5.38 total. tsc + eslint clean.

#### (3) Video generation research

- Doc: `20261006_VIDEO_GENERATION_RESEARCH.md` (API, restrictions, cost table for 24 models at
  one 5 s video each, test results, 16 proposed challenges, build outline).
- Source of model capabilities/prices: `GET https://openrouter.ai/api/v1/videos/models`
  (durations, frame images, resolutions, `pricing_skus`). The catalog rows have price "0".
- Tests (scratch script, not in repo), fictional portrait front+profile from FLUX.2 Klein ($0.029),
  stored at S3 `probes/video-2026-10-06/`:
  A Grok 1.5 Lite T2V 3 s 480p $0.06 (two glasses, glass doesn't break); B Grok 1.5 Lite first
  frame $0.07 (identity held, 544×544 despite 16:9); C Grok 1.5 Lite refs → 400 not supported;
  D Seedance 2.0 Fast refs → 400 "may contain real person" (fictional face); E Wan 2.7 refs 2 s
  720p **$0.50** (listed $0.10/s); F Grok Imagine Video refs 2 s 480p $0.104 (best identity);
  G Veo 3.1 Lite refs → 400 integration doesn't support refs. Rejections cost $0.
- Re-download of a finished job by id works (2 min after); retention undocumented.
- Spent $0.76 of the $1 allowance. Balance **$11.21**.

Pending:
- Johanna decides on lineup/budget; nothing video-related is built in the app.
- Re-check that job A (`gen-vid-1791315688-keLx1yGtqJbUcxrWuYiM`) is still downloadable later.

### Video challenges: build (night)

Johanna's picks: models that can make a **3-second** clip (supported_durations includes 3):
Grok Imagine Video / 1.5 / 1.5 Lite, Wan 3.0 / 3.0 Prime / 2.7, HappyHorse 1.0 / 1.1,
Kling 3.0 Pro / Std, Runway Gen-4.5. Challenges: glass knocked off a table by a **Scottish fold**
shatters on tile; count to five; typewriter; scary clown lures a child to a storm drain with a
balloon and pulls them in; shaky police body-cam, officer on foot running toward a carjacking in
progress. Remaining test allowance: $0.24.
- Built (uncommitted at this point): lib/videoGeneration.ts (VIDEO_DEFAULTS 3 s / 720p / 16:9 /
  audio off, VIDEO_LINEUP, resolveVideoSettings, videoCostUsd), lib/videoModels.ts (GET
  /api/v1/videos/models, 1 h cache + data/video-models.json), openrouter.ts submit/check/run
  video job, executeRun video branch (job id → Run.externalId at submit), persistFirstTurn stores
  video artifacts and fails a run with no clip, `pnpm video-poll`, Arena (catalog filter to
  3 s-capable models, video preset bucket, <video> in columns + large view, cost line), batch-run
  (per-second estimate, batch API off for video).
- `pnpm create-benchmark video-generation …` + `pnpm create-challenges challenge-defs/video-generation.json`:
  5 challenges v1.0, private.
- Smoke (batch-plans/video-generation-2026-10-06-smoke.json): Grok 1.5 Lite on the fold, $0.09,
  35 s, session 63cae9fe. 1280×720 24 fps 3.04 s, stored as video artifact. One glass; water spills
  before the paw touches; glass lands intact. Test spend now $0.85.
- Main plan batch-plans/video-generation-2026-10-06.json: 9 runs, dry run ≤ $1.62. Running.
- Main plan result: 4 rounds, 7 runs, $1.95; stopped before body-cam (plan cap $2). Kling 3.0 Std
  billed **$0.42** per 3.04 s clip (= 5 × $0.084, a 5 s minimum charge), delivered 1920×1080 for a
  720p request. Clown: Grok 1.5 Lite attempt 1 "Generated video rejected by content moderation"
  (billed $0.09 per /api/v1/generation, recorded $0 → fixed row + code), retry passed.
  Sessions: fold 63cae9fe, count ffa3ef19, typewriter b76d0620, clown 9a62aca5.
- Clip notes: fold — Grok water spills before paw, glass intact; Kling upright ears (no fold),
  top-down. Count — Grok 1→2→5; Kling 1→2→1→3→5. Typewriter — Grok word present from frame 1;
  Kling types RIC…RICHMOND in order, handwritten-looking font, carriage static. Clown — Grok red
  balloon + yellow raincoat (It), round manhole; Kling yellow balloon, dark raincoat, curb inlet.
- Fixes: failed video jobs record billed cost/finish_reason (videoJobBilling, recordVideoJobBilling,
  also in video-poll); friendlyError names content moderation; videoCostUsd assumes a 5 s billing
  minimum except Grok (measured exact).
- Test spend by balance: $12.04 → $9.08 = **$2.96** of the $3. Body-cam not run.
- `batch-plans/video-generation-2026-10-06-complete.json` (not run): joins the other 8 preset
  models to the 4 rounds + body-cam with all 10. Dry run ≤ $20.43 (≤ $4.49 per full round).

Pending:
- Johanna: credits/decision on the complete plan; body-cam has no runs yet.
- Image-to-video benchmark: type support exists (first frame), no challenges picked yet.
- Round Review is not sent the clips.

### Cheap video lineup (dry run only)

- Johanna: omit every model that bills a minimum above 3 s, and the most expensive ones.
- Providers (GET /api/v1/models/<id>/endpoints): Kling 3.0 Std/Pro and Wan 2.7 → AtlasCloud (both
  measured 5 s minimums were AtlasCloud); Wan 3.0 / 3.0 Prime / HappyHorse → Alibaba; Grok → xAI
  (billed exact seconds); Runway → Runway.
- Plan `batch-plans/video-generation-2026-10-06-cheap.json`: add Grok original, Wan 3.0, HappyHorse
  1.1 to the four rounds; body-cam with those + Grok 1.5 Lite. Omitted: Kling Std/Pro, Wan 2.7
  (AtlasCloud), Grok 1.5, Wan 3.0 Prime, Runway (priciest per clip). Dry run ≤ $6.11 for 16 runs
  (assumes 5 s minimum on the Alibaba models); ≈ $4.12 if they bill exact seconds. Not run.
