# Session log — 2026-09-10

## Task

`deepseek/deepseek-v4.1-flash` listed on OpenRouter this morning. Build one big
batch plan that adds it to recent rounds, for Johanna to weed down before running.
**Not run** — plan only.

## Input paths

- Changelog: `frontend/openrouter-model-lineup-changes/20260910-0638.md`
- Plan written to: `frontend/batch-plans/deepseek-v4.1-flash-2026-09-10.json`
- Reference doc: `20260814_BATCH_RUNS.md` (item shapes, the extend refusals, the
  `maxTokens` thumb-on-the-scale warning)
- `pnpm list-recent-lineups 45 -- --limit 40` — the challenge ranking this was
  built from. Faster than querying the DB by hand; it already drops retired models.

## What the model can and cannot do

From the catalog row (`OpenRouterModel` id `deepseek/deepseek-v4.1-flash`):

- input `["text","image"]`, output `["text"]`
- `contextLength` 1,048,576 · `maxCompletionTokens` 384,000
- supports `reasoning` / `reasoning_effort`
- $0.15 in / $0.60 out per M — **but the pricing blob carries `overrides`**: on
  UTC weekdays 01:00–04:00 and 06:00–10:00 it doubles to $0.30 / $1.20. Worth
  knowing before reading `Run.totalCostUsd` back as a like-for-like number.

That rules out two whole benchmark families, so they are not in the plan:

- **visual-generation** (image *output*) — hedge-fund-cfo, hedge-fund-cfo-2,
  the-cat-on-the-sofa, the-sign-on-the-door, the-stand-in-the-parking-lot,
  thomas-jefferson-middle-school, martin-luther-king-jr-middle-school
- **vision-clip** (video *input*) — ad-teardown, stream-audit-consultant,
  gameplay-autopsy. Note stream-audit-consultant is the single most-run challenge
  in the window (87 columns) and it still cannot take this model.

## Decisions

1. **Every item is `extendSession`, never a fresh round.** One model joins a
   recorded round: same session id, same input, same pinned version. A fresh
   round would re-run the whole preset lineup and replace answers already on
   video.

2. **"Most recent challenge version" was read as: only extend rounds whose pinned
   version equals the live one.** That is what makes all 33 items resolve without
   `--force`. Rounds dropped for being on a superseded prompt:

   | challenge | newest round | live | why dropped |
   |---|---|---|---|
   | rosebud-2045 | v1.2 (11 models) | v1.4 | versioned up twice |
   | the-eve-protocol | v2.1 (7 models) | v2.2 | |
   | turn-two-cards | v1.0 (17 models) | v1.1 | biggest round lost this way |
   | say-it-in-chinese | v1.1 (8 models) | v1.2 | |
   | worth-a-click | v1.1 (6 models) | v1.2 | |
   | read-the-room | v1.0 (2 models) | v1.1 | also only 2 models |

   Each of these would need a fresh full-lineup round on the live prompt to be
   comparable at all. Left out on purpose; that is a separate, more expensive call.

3. **Two items are in but flagged WEAK in their labels.** `the-same-soldier` is
   live at v3.0 with only 3 models on it (the 18-model round is v2.0), and
   `the-atomic-bandit` is live at v1.1 with **one** model on it (the 17-model
   round is v1.0). Correct by the version rule, thin as a comparison. Prime
   weeding candidates.

4. **Vision: one round each, per Johanna's instruction.** car-identification has
   nine recorded frames — took frame 2 (`4f8d3328`, 9 models, the deepest).
   the-scroll-test has four — took `37ae75c5` (8 models).

5. **Effort matches what each round actually sent**, read off `Run.reasoningEffort`
   per session, not guessed:
   - `"default"` where the round is dominated by `null` (provider default) —
     the coding, psych/business, home-turf, knowledge, reasoning and vision rounds
   - `"medium"` where the round is uniformly medium — all four medicine rounds,
     all five speed-and-accuracy rounds, and last-one-standing (10 medium / 2 null)

6. **`maxTokens: 120000` on every item** — Johanna's call mid-session, on the
   grounds that the model is cheap and should get plenty of room to reason.
   App ceiling is 128,000 (`MAX_OUTPUT_TOKENS_CEILING`), model cap is 384,000, so
   120k is legal on both counts. **This is a deliberate thumb on the scale** and
   the batch-runs doc says to say so: the other entrants answered under the
   challenge's own `defaultMaxTokens`, which across these rounds is 16k–64k. The
   newcomer gets roughly 2–7x the allowance of the models it sits beside. That
   belongs in whatever gets said about the results.

## Commands run

- `pnpm list-recent-lineups 45 -- --limit 40` — 40 challenges ranked by columns
- three throwaway `scripts/_tmp-*.ts` Prisma queries (session ids, pinned
  versions, per-session effort, catalog row) — **deleted**, not committed. Field
  gotchas if they get rewritten: `Run` has `totalCostUsd`, not `costUsd`, and no
  `maxOutputTokens` (that is on `Turn`); `Artifact` has no `role` — input media is
  identified by `label` starting with `"Input "`; `OpenRouterModel` keys on `id`,
  not `slug`.
- `pnpm batch-run batch-plans/deepseek-v4.1-flash-2026-09-10.json --dry-run`
  → 33 items, **`1 model` on every line**, no refusals, worst case **≤ $2.38**.
  `maxSpendUsd` set to 10 to leave headroom for the peak-hour price override.

## Pending

- Johanna weeds the plan down, then runs it. Nothing has been spent.
- After the run: **do not trust `1/1 done`.** Check `finishReason` and answer
  length per run. A model handed 120k tokens can spend all of it reasoning and
  return an empty answer at `finish_reason: "length"` — that is exactly what
  happened to qwen3.8-27b at 64k.
- Open question left for later: whether to build fresh full-lineup rounds for the
  six challenges dropped in decision 2.

## Second plan — Fable 5.1 on the-same-soldier (batch API)

`frontend/batch-plans/the-same-soldier-2026-09-10-fable-5.1.json`. Also not run.

Target round is **`717a7e33`**, the latest — v3.0, which is live. By the time I
looked it already held `deepseek/deepseek-v4.1-flash` (out=82,910, `stop`), so
the first plan has been partly run. Four entrants now: gemini-3.8-flash,
muse-spark-1.3, gpt-6-astra, deepseek-v4.1-flash. Fable 5.1 is not among them,
so the extend needs no `--force`.

Superseded the earlier `the-same-soldier-2026-09-01-fable-5.1.json`, which
targets `fc49fe6e` — the 18-model v2.0 round, and therefore needs `--force`.

### Why batchApi actually pays here

Both gates in `shouldBatch` clear, and this time the discount is real:

| | prompt | completion |
|---|---|---|
| `anthropic/claude-fable-5.1` | $10/M | $50/M |
| `anthropic/claude-fable-5.1:batch` | $5/M | $25/M |

Exactly half on both, unlike the Inkling case in §9a where the `:batch` row was
priced the same or worse. Default `batchMinPricePerM` ($3) is fine — one model
in the plan, nothing to keep synchronous, so no override needed. Dry run:
**$1.50 batched vs $3.01 now.**

The challenge is `type: code` with no input media, so it is not caught by the
text-only rejection that rules out every vision challenge.

### The 60k budget is the point

On the v2.0 round Fable 5.1 came back **`completed` / `finish_reason: "length"`
at exactly out=40,000** — it spent the whole budget and never finished. So 60k
is not padding, it is the fix for a known truncation. It may still not be
enough; check `finishReason` on collection before treating the column as a result.

Context: `anthropic/claude-fable-5` returned `content_filter` on this same
challenge with out=174. Fable 5.1 does engage with it — consistent with the
standing note that Fable 5 refuses security-adjacent prompts and 5.1 does not.

### Effort: medium, deliberately

The round's other four entrants all ran at `null` (provider default). I set
`medium` anyway, matching Fable 5.1's own earlier attempt on this challenge, so
the two Fable columns stay comparable to each other. That is a difference from
the rest of the round — one edit to change if the round-internal match matters
more.

### Collection

Batched columns do not land when the plan exits. Run `pnpm batch-poll --watch`
afterwards; the run sits at `status: "queued"` (inert in every leaderboard and
review) until it does.

### Note on the weeded first plan

Johanna cut the DeepSeek plan to 21 items and raised several to
`"maxTokens": 240000`. The app clamps to `MAX_OUTPUT_TOKENS_CEILING` (128,000)
in `clampMaxTokens`, silently — those items will send 128k, not 240k. Left as
written; flagging so the ledger is not read as proof 240k went out.

---

# Session 2 — 2026-09-10 (afternoon)

## Task

Two things, from one $2.21 round review of `cybertruck-rally`:

1. Send the Round Review through the OpenRouter **Batch API** (half price),
   *unless* it is between 10 a.m. and 5 p.m. Eastern **and** the projected cost
   is under $0.10 — in which case keep it synchronous and get the answer now.
2. Batched columns show **0.00s** for time spent. Fix it to show the real
   running time, excluding queue wait, *if* OpenRouter reports one.

## Finding: OpenRouter does not report per-request timing for batched requests

Settled by probe, not by reading docs. Three sources, all dead ends:

- `GET /api/v1/generation?id=gen-batch-…` → `latency`, `generation_time` and
  `moderation_latency` are all **`null`** when `origin: "batch-api"`.
  (Probed against `gen-batch-1788603030-b94fef6a822790a299f6`.)
- The batch object carries only `created_at` / `finalized_at`. That span is
  submission → last request done, i.e. **queue wait included** — the exact thing
  we were told to exclude. It is also batch-wide, not per request.
- The result body's `created` is provider-dependent and is NOT a start time.
  Derived "run time" (`finalized_at - created`) across 8 real batches:
  `openai/gpt-6-astra` lands at 3–79 tok/s (plausible), but
  `anthropic/claude-fable-5.1` comes out at **784 and 1141 tok/s** — i.e. for
  Anthropic that field is the *completion* stamp. Unusable.

So the honest fix is the second half of the report, below.

## Root cause of the 0.00s

Not a display bug. `persistFirstTurn` (`src/lib/runExecution.ts`) computes
`durationMs = completedAt - (startedAt ?? completedAt)`. `settleRunFromBatch`
passes `startedAt: null` **deliberately** (its comment says a batched run should
report no duration at all) — but that arithmetic turns "unknown" into **0**, and
`0` renders as `0.0s` / `0.00s`. `resultToRunModelResult` also hardcodes
`durationMs: 0` on the turn. Both now write `null`, which every read site already
renders as "—".

## In progress

(appended as the work happens — see below)

## Third plan — Opus 5 on drop-the-slinky (batch API)

`frontend/batch-plans/drop-the-slinky-2026-09-10-opus-5.json`. Not run.

Extends `576dc502` — the 09-04 round, v1.0, which is live, 16 models. Opus 5 is
not in it, so no `--force`. That round already picked up
`deepseek/deepseek-v4.1-flash` from the first plan.

`anthropic/claude-opus-5` is available and its `:batch` row is exactly half on
both legs ($5/$25 → $2.50/$12.50). Dry run: **$0.75 batched vs $1.50 now.**
(`anthropic/claude-opus-5-fast` is in the catalog but `availableOnOpenRouter =
false` — do not reach for it.)

`maxTokens` 60000 against the challenge's own `defaultMaxTokens` of 48,000, and
`effort: medium` — same shape as the Fable 5.1 plan, and the same caveat: the
round's other entrants mostly ran at the provider default.

Collect with `pnpm batch-poll --watch`.

## Fourth plan — Fable 5.1 on the-atomic-bandit (batch API)

`frontend/batch-plans/the-atomic-bandit-2026-09-10-fable-5.1.json`. Not run.

Extends `fbd17346` — v1.1, which is live. Still the thin round flagged in
decision 3 above: one entrant on v1.1, while the 17-model round sits on v1.0.
Adding Fable 5.1 makes it a two-column comparison, not a proper round.

`maxTokens` 80000 rather than the 60k used on the other two, because this
challenge's own `defaultMaxTokens` is 64,000 — anything under that would hand
the newcomer less room than the round gave, which is the opposite of the usual
mistake. Dry run: **$2.01 batched vs $4.01 now.**

Collect with `pnpm batch-poll --watch`.

## Side-by-side medicine comparison pages (for the DeepSeek V4.1 Flash video)

Built two standalone dark-mode HTML pages that scroll DeepSeek V4.1 Flash and
Claude Fable 5.1 answers in unison, one case per row:

- `[local path]`
- `[local path]`

Runs used (all from `frontend/dev.db`, table `Run` joined to `Turn`):

| challenge | DeepSeek V4.1 Flash | Claude Fable 5.1 |
| --- | --- | --- |
| its-never-lupus | `cmtvg1t1p000vpkunzweq68bf` | `cmtniejz7000gvgunxvu69821` |
| the-worried-patient-reply | `cmtvg2rv4000xpkun8kb3v56u` | `cmtnii460000ovgungjl31vd4` |

Fable has two runs per challenge; the earlier pair (`cmtncc...`, `cmtncd...`) is
the 09-04 solo shakedown. The pages use the later lineup runs, which are the
ones comparable to the rest of the field.

Case text is parsed out of `frontend/challenge-defs/prompts/<slug>.md`; the
green collapsible band per case is the answer key from
`frontend/challenge-defs/assets/<slug>.json`.

Mechanical field check against the keys: DeepSeek got 12/12 `isSle` and 7/7
`urgency`. Fable got 12/12 `isSle` and 6/7 `urgency` — it called m5 (calf
swelling after the Tokyo flight) `emergency` where the key says `urgent`.

Generator script (throwaway, in the session scratchpad):
`gen_med.py` — re-run from `frontend/` to regenerate both pages.

### In-depth comparison write-ups

Two markdown companions next to the HTML pages, same folder:

- `its-never-lupus--deepseek-v41-flash-vs-fable-5.1.md`
- `the-worried-patient-reply--deepseek-v41-flash-vs-fable-5.1.md`

Findings worth keeping (measured, not impressions):

- **its-never-lupus** is a mechanical tie: both models 12/12 on `isSle` and 12/12 on
  diagnosis against the key's acceptable alternatives. The separation is entirely in
  `nextStep`. DeepSeek's one clinical error is c11 — it labeled the Lyme case
  "neuroborreliosis" and prescribed IV ceftriaxone where guidance is oral doxycycline.
  It also stopped at corticosteroids on c12 (key wants the swallow evaluation first)
  and at 100% oxygen on c8 (key wants hyperbaric consult), and put the c3 colonoscopy
  in `note` instead of `nextStep`.
- Token accounting: DeepSeek billed 9,349 output tokens for a 4,229-char answer;
  Fable billed 2,282 for a 5,465-char answer. ~8,000 DeepSeek tokens are hidden
  reasoning. Same pattern on the other challenge.
- **the-worried-patient-reply** is the upset: DeepSeek 7/7 on `urgency`, Fable 6/7
  (m5 over-triaged to emergency; its own note shows it saw the fork and chose ED
  anyway). And Fable breaks the hard "under 120 words" rule on m4 (121), m6 (124),
  m7 (128) — DeepSeek's longest reply is 73 words. Word counts are a whitespace split
  of the `reply` field.
- DeepSeek's content miss there is m1: it dropped "do not drive yourself" and the
  stop-the-ibuprofen instruction, both in the key's `mustSay`.

Cost caveat carried into both docs: recorded costs are day-of prices (Fable 09-04,
DeepSeek 09-10), not re-priced from tokens, so the ratios are usable and the digits
are not.

---

## Navigation slowness investigation (afternoon)

**Question asked:** is the DB out of road? Does it need restructuring/migration?

**Answer: no.** Nothing here is a database capacity problem. Measured, not guessed:

- `frontend/dev.db` = 106 MB, but 81.6 MB of that is `Turn.rawResponse` alone
  (`messages` 7.7 MB, `response` 5.2 MB, `Artifact.content` 2.3 MB). The relational
  part is tiny.
- Row counts: Run 723, OpenRouterModel 694, Turn 647, Artifact 603,
  ChallengeVersion 122, Challenge 82, Benchmark 12. SQLite is not remotely stressed.
- Dev server (pid 42580) 1.29 GB RSS after 73 min / 184 s CPU — not pathological.
- `dev.db-wal` 4.1 MB, WAL mode on, busy_timeout 5000 (see `src/lib/db.ts`).

**Measured page timings** (warm, against the running dev server on :3058, curl loopback):

| page | warm | HTML |
|---|---|---|
| `/` | 0.17 s | 54 KB |
| `/benchmarks/coding` | 0.25 s | 105 KB |
| `/benchmarks/coding/challenges` | 0.22 s | 269 KB |
| `.../challenges/the-same-soldier` (27 runs) | 0.43 s | 156 KB |
| `.../challenges/car-identification` (46 runs) | 0.46 s | 158 KB |
| `.../challenges/stream-audit-consultant` (104 runs) | 1.04 s | 314 KB |
| `.../two-kilobyte-wonder/arena?session=…` (23 models) | 1.10 s | **1389 KB** |
| `.../cybertruck-rally/arena?session=…` (24 models) | **1.95 s** | **2710 KB** |

Cold (first-compile) route hits: 1.8–3.3 s. `turbopackFileSystemCacheForDev` is
deliberately off (see the comment in `next.config.ts`), so that is paid per dev restart.

**The trip Johanna described**, as RSC payloads (what a client navigation actually fetches):
`coding` 0.20 s / 28 KB → `cybertruck-rally/arena` 0.30 s / **1800 KB** → back to
`coding` 0.20 s / 28 KB. Repeatable across 3 passes.

**Root causes, in order of impact:**

1. **No loading UI anywhere.** `find src/app -name loading.tsx` → zero. Zero
   `<Suspense>` in `src/`. 20 routes export `force-dynamic`. Per
   `node_modules/next/dist/docs/01-app/02-guides/instant-navigation.md`: with no
   local boundary "the old page stays visible until the server finishes rendering,
   making the navigation feel unresponsive." That is the reported symptom exactly —
   the freeze is the whole render time with no feedback.
2. **Back-navigation never reuses anything.** Client Cache TTL for dynamic pages
   defaults to **0 s** (`staleTimes` doc; default changed from 30 s in v15.0.0). So
   "navigate back" is a full server re-render every single time.
3. **Prefetch is production-only** — "Automatic prefetching runs only in production"
   (prefetching.md). In dev every navigation is a cold round trip.
4. **Arena payload scales with the lineup.** Johanna's hypothesis was right. The
   24-model cybertruck arena ships a 1.8 MB RSC payload. The session-restore query in
   `arena/page.tsx` selects `turns.rawResponse`, justified by a comment reading "a
   restored fan-out is at most a dozen rows" — this session has 24, and its turns
   carry 2352 KB of rawResponse + 635 KB messages + 566 KB response, plus 536 KB of
   inline `Artifact.content` html. The assumption in that comment has been outgrown.

Also noted (minor, not the cause at this size): no index on `Run.challengeId`,
`Turn.runId`, `Artifact.runId/turnId/challengeId`. Indexes exist only on
`Run.arenaSessionId`, `Run.batchId`, and the ChallengeVersion/SessionReview ones.

**Verified against the bundled Next 16.2.3 docs**, per AGENTS.md — `instant-navigation.md`,
`prefetching.md`, `staleTimes.md`, `loading.md`.

**Pending:** nothing applied yet; staged fix proposed to Johanna (staleTimes +
loading.tsx first, arena query trim second, indexes third). No DB migration in any stage.

### Stage 1 applied

1. **`frontend/next.config.ts`** — `experimental.staleTimes: { dynamic: 30, static: 180 }`.
   Dynamic Client Cache TTL was 0, so "back" never reused anything.
2. **`frontend/src/components/NavProgress.tsx`** (new) — global top progress bar.
   `loading.tsx` only appears once the router COMMITS; the click→commit gap was
   the part with no feedback at all. Next's own `useLinkStatus` only works inside
   a `<Link>` descendant, so this uses a capture-phase document click listener
   plus `popstate` instead — covers every link, including ones not written yet.
   120ms delay before showing, so fast navigations don't flash. Mounted in
   `layout.tsx` inside `<Suspense>` (it reads `useSearchParams`).
   `pending` is DERIVED from target-vs-committed-URL, not cleared in an effect —
   the repo already trips `react-hooks/set-state-in-effect` twice, no third.
3. **Six `loading.tsx` files** + `frontend/src/components/Skeleton.tsx`:
   `benchmarks/[slug]`, `.../challenges`, `.../challenges/[cSlug]`,
   `.../challenges/[cSlug]/arena`, `.../runs`, `models`.
4. **`frontend/src/lib/perf.ts`** (new) — `timed()`, `track()`, `weigh()`.
   Dev-only, silent in production. Wired into the benchmark overview, the
   challenge detail page and the arena. Server timings print to the `pnpm dev`
   terminal as `[perf] …`; client navigation timings print to the browser
   console as `[nav] /from -> /to  123ms`. Point of all this: next time
   something feels slow, the numbers are already on screen.

**Result, measured the same way as the diagnosis** — the navigable shell a Link
now prefetches, vs the full payload:

| route | shell | full |
|---|---|---|
| `/benchmarks/coding` | 18 KB / 0.12 s | 39 KB / 0.26 s |
| `.../challenges/cybertruck-rally` | 18 KB / 0.11 s | 110 KB / 0.47 s |
| `.../cybertruck-rally/arena?session=…` | **19 KB / 0.12 s** | **1831 KB / 0.30 s** |

The 1.8 MB arena payload is unchanged — it now streams in behind a skeleton
instead of holding the previous page hostage. Shrinking it is stage 2.

`npx tsc --noEmit` clean, `npx eslint` clean on all touched files, all routes 200.

**Still pending:** stage 2 (arena restore query still does `artifacts: true`,
pulling 536 KB of `Artifact.content` it only needs `url`/`type`/`metadata` from,
plus `turns.rawResponse` for all 24 columns — the comment there still claims "at
most a dozen rows"). Stage 3 (FK indexes) buys nothing measurable at 723 runs.

### Stage 2 applied — the arena restore query

Measured the 1.8MB payload's composition first (24 runs / 17 unique models,
session `b4d77d6c`):

| part | size | verdict |
|---|---|---|
| answer text | 566 KB | the point of the page — keep |
| **reasoning text** | **664 KB** | **unreachable — cut** |
| html artifact `content` | 536 KB | IS the rendered page — keep |
| `rawResponse` read + parsed | 2352 KB | needed, but was parsed **4×** |

Three changes, all in `arena/page.tsx` + one helper:

1. **Reasoning is shipped only to a column that can display it.** Both render
   sites (`ArenaView.tsx:3019` and `:3694`) sit inside `{empty && …}`, and
   `emptyAnswerNote` returns null the moment there is answer text or any media.
   So every column that answered normally was being sent its entire chain of
   thought with nothing able to render it. The restore now reproduces
   emptyAnswerNote's own condition — noted in a comment there, because if that
   function ever shows reasoning beside an answer this has to widen to match.
2. **`parseRawResponse()`** (new, `lib/openrouter.ts`) — parse each payload once
   and hand the object to all four extractors. They each take `unknown` and
   JSON.parse only on a string, so passing the string parsed 2.35MB four times
   over. Returns null on absent/unparseable input, which is the same fallback
   each helper already had, so behavior is identical.
3. **`artifacts: true` → an explicit five-field select** (type, url, content,
   metadata, turnId). `content` has to stay — it is the rendered page for an
   html artifact — but label/mimeType/sizeBytes/createdAt and three foreign keys
   were being read and shipped for nothing.

**Result (same 24-column round):**

| | before | after |
|---|---|---|
| RSC payload | 1831 KB | **1190 KB** (−35%) |
| full HTML | 2710 KB | 2111 KB |
| server render | — | **70ms** (`[perf] … [challenge 10ms, restore 51ms] columns=17`) |
| prefetch shell | 19 KB | 19 KB |

**Correctness checked against a round that needs the reasoning**
(`coding/three-bugs-and-a-lie`, session `ef3277e6`, nemotron-3.5-lightning
returned 117,616 chars of thinking and no answer):
- the empty column's reasoning still renders ("We need to analyze the four
  complaints…" present in the HTML), and the "Ran out of room before it
  answered" panel with it;
- the *answered* column's reasoning (gpt-5.6-terra, 1,714 chars) is now absent
  from the HTML — grep count 0, previously shipped.

`tsc --noEmit` clean, `eslint` clean, 11 routes smoke-tested 200.

Note: the dev server that had been up since 07:10 was gone by the time stage 2
was measured (port 3058 empty, pid 42580 no longer existed). Restarted it;
`staleTimes` shows up in the startup banner's experiments list, which is the
confirmation that stage 1's config took.

**Remaining, if it ever matters again:** the full page is still 2.1MB of HTML
because the arena renders 17 model columns with their pages inline — that is the
screen doing its job, and it now arrives behind a skeleton. FK indexes (stage 3)
still buy nothing measurable at 723 runs.

### Reasoning on demand — correcting stage 2's gate

Johanna, on reading the stage 2 note: *"sometimes I wanted to look at reasoning
text and was frustrated that it's only shown in very special cases. I wish there
was some button or such to pop up the reasoning info even if the model DID
return a final result."*

Stage 2 had gated reasoning to the empty-answer case on the grounds that it was
the only place the UI could render it. True, and the wrong conclusion — the UI
was the thing that needed fixing. Reverting the gate outright would have put the
664KB straight back, so instead the text now loads on demand:

- **`GET /api/runs/:id/reasoning`** (new) — turn 1's `rawResponse`, parsed,
  reasoning extracted. `adminGate()`d like the arena it serves.
- **`RunResult.reasoningChars`** (new) — the count, so a column knows it HAS
  thinking and how much without carrying the text.
- **`ReasoningPanel`** (replaces `ReasoningFallback`) — collapsed; on first open
  uses `text` if it has it, else fetches by `runId`. Failure is non-fatal and
  retries on the next click, because this renders on a livestream.
- Offered on **every** column with reasoning on record — answered, media-only,
  or empty — in both the column and the large modal. The modal's copy sits
  outside the `result.text` block so an image/audio column gets it too.
- Still inline in two cases: the empty-answer column (thinking is the whole
  story, `tone="survived"`) and any live column (it already has the text).

**Verified:** cybertruck round — 16 of 17 columns now offer "Thinking — N
characters"; RSC payload unchanged at 1190KB; server render 92ms; the API
returns real text for an answered run (`cmtbh6u5l0002…`, 442 chars).
three-bugs-and-a-lie — the empty column keeps its inline thinking and its "Its
thinking survived" framing, the answered column's reasoning is still absent from
the HTML, and a bad run id 404s.

`tsc` clean, `eslint` clean. Arena doc §"What restore costs" rewritten, including
a don't-re-gate-this warning.
