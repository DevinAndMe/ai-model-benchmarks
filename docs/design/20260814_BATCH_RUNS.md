# Batch runs — challenges answered with nobody watching

`pnpm batch-run <plan.json>` runs a lineup of models against a collection of
challenges, unattended. Reference notes for anyone about to change it. Written
so a fresh session can extend it without re-deriving the design.

Files:

| File | Role |
|---|---|
| `frontend/scripts/batch-run.ts` | The whole runner. Plan parsing, resolution, estimate, the loop, the ledger. |
| `frontend/scripts/batch-poll.ts` | Collects columns sent to the OpenRouter Batch API. See §9b. |
| `frontend/src/lib/openrouterBatch.ts` | The Batch API client, its pricing gate, and what it refuses. |
| `frontend/src/lib/runExecution.ts` | `executeRun()` — the run lifecycle the runner and `POST /api/runs` share. |
| `frontend/batch-plans/*.json` | Plans (tracked). `example.json` is a runnable one. |
| `frontend/data/batch-runs/*.json` | Ledgers (gitignored), one per plan, rewritten after every item. |

---

## 1. Why this exists

The Arena is a *recording* tool: one input fanned out to many models with the
answers landing in columns while the camera runs. It is the right tool for the
part of the video the audience watches, and the wrong one for the forty minutes
of dead air that get cut in the edit. Running every challenge live means sitting
and waiting, then paying for it again in editing.

The premise this rests on: after a few real-time videos, an audience has seen
what the results look like as they arrive, and a batch-produced round is not a
weaker claim — because it is **produced by the same code path**. That is not a
slogan; it is the design constraint the runner is built to satisfy, and §2 is
how it is met.

## 2. A batch item is an arena round

Each item stamps its runs with a `Run.arenaSessionId` exactly as the Arena's
"Run on all N models" does. Consequences, all of them free:

- the round appears in **arena history** for its challenge;
- `arena?session=<id>` **restores** it — columns, input, verdicts;
- the **Round Review** picks its entrants by session id, so a batch round is
  reviewable with no extra plumbing;
- `/publish` curates it, and the compare gallery deep-links it;
- runs default to `visibility: "private"`, so a batch fills the private pool and
  nothing reaches the public site until it is published and re-snapshotted.

This is why the runner is worth having rather than a script that dumps JSON
somewhere: **nothing downstream has to know a round was run this way.**

The shared lifecycle is `executeRun()` in `lib/runExecution.ts` — challenge and
version resolution, the run row (created *before* the call, so a failure still
records what it was attempting), input artifacts, OpenRouter vs. `script/…`
dispatch, and the turn. `POST /api/runs` is now a translation layer over it:
parse the body, `adminGate()`, call, map the outcome onto a status code. The
same argument that put `persistFirstTurn` in that file applies with more force
here — a second copy of the run lifecycle drifts on the first schema change, and
the drift is invisible until forty runs have recorded the wrong version.

## 3. Sequential across items, parallel within one

Every model in an item fires at once (`Promise.allSettled`, exactly like the
Arena), and **the item is not finished until every one of them is done or
failed**. Only then does the next item start.

That ordering is the whole scheduling design and it is deliberate: it bounds how
many endpoints are hit at once, keeps one round's cost and failures attributable
to that round, and makes a finished plan readable top to bottom. `concurrency`
in the plan caps models in flight per item if a provider is rate-limiting;
the default (`0`) is all of them, which is arena parity.

## 4. The three item shapes

```jsonc
{ "challenge": "the-qa-pass" }
// A fresh round on the live prompt.

{ "rerunSession": "<arenaSessionId>" }
// A NEW round on the same input as an earlier one. Also answers the LIVE
// prompt — "new round" means the same thing here as it does in the Arena.
// The input is reused off S3; nothing is re-uploaded.

{ "extendSession": "<arenaSessionId>", "add": ["vendor/new-model"] }
// Join an existing round: same session id, same input, same challenge version.
```

`extendSession` is `runAdditional()` from the Arena run headless, and it is the
shape that earns the feature. When a model launches, one command adds it to
every round it missed, and each addition lands *in* the round it joins rather
than in a second session that splits the comparison everywhere the session id is
the unit. §5 is a worked example, with the two traps that come with it.

**Version pinning is the part that is not cosmetic.** A round answers one
`ChallengeVersion`. A new round resolves the live one *once, up front*, and pins
it explicitly for every model in the item — so an edit to the challenge while a
long batch is running cannot split the round. An extend pins the version the
round on file actually answered, which matters because "later" is exactly when
the prompt has been edited: without it the models you add next month answer a
different question while sitting in the same comparison, under one review, with
nothing on any screen saying so.

A round whose runs predate version recording cannot be pinned. Those items
**refuse** rather than guess, and name the escape hatch
(`"allowUnpinnedVersion": true`), which runs them against the live prompt and
prints a note saying so.

## 5. Adding a model to a round that already ran

The common case, and the one `extendSession` was built for: a model launches on
a Thursday, four rounds were recorded on the Wednesday, and the question is what
it would have done. The answer must land **inside those four rounds** — same
session ids, same input, same prompt version — because the session id is the unit
everywhere downstream, and a fifth session holding one model compares against
nothing.

### The worked example

`qwen/qwen3.8-27b` listed on OpenRouter the same day as a coding recording. It
was added live in the Arena, produced nothing in half an hour, and was dropped
from the take. Adding it to all four recorded rounds afterwards is one plan file
(`batch-plans/coding-2026-08-14-qwen3.8-27b.json`):

```jsonc
{
  "name": "Coding 2026-08-14 — add Qwen3.8 27B to the four recorded rounds",
  "maxSpendUsd": 2,
  "retries": 0,
  "items": [
    {
      "label": "two-kilobyte-wonder +qwen3.8-27b",
      "extendSession": "2b2df9cd-792c-40e1-b908-98e2a6cd2a30",
      "add": ["qwen/qwen3.8-27b"],
      "maxTokens": 64000
    }
    // …one item per round, each naming that round's session id
  ]
}
```

```
$ pnpm batch-run batch-plans/coding-2026-08-14-qwen3.8-27b.json --dry-run

   1. two-kilobyte-wonder +qwen3.8-27b             v1.0   1 model    ≤ $0.2051
   2. the-queue-that-stopped +qwen3.8-27b          v1.0   1 model    ≤ $0.2054
   3. the-same-soldier +qwen3.8-27b                v2.0   1 model    ≤ $0.2054
   4. drop-the-slinky +qwen3.8-27b                 v1.0   1 model    ≤ $0.2052

  worst case ≤ $0.8211 for 4 runs
```

**`1 model` on every line is the thing to check, and `--dry-run` exists to show
it before any money moves.** It is the proof that the other six entrants are not
about to be re-run — which would cost twenty times as much and, worse, would
replace the answers a video has already shown viewers with different ones.

Note the versions resolve per session, not per challenge: `the-same-soldier` is
on v2.0 while the rest are on v1.0, because that is what each round answered.
Nothing in the plan says so; it is read off the runs.

### Where the session ids come from

The **ledger** of the batch that produced the rounds
(`data/batch-runs/<plan>.json`) records `arenaSessionId` and `arenaUrl` per item
— that is what it is for. For a round run live in the Arena, take the id from the
arena history screen or the `?session=` in the URL. Either way, confirm before
running: the ledger is rewritten by the next invocation of *that plan file*, so a
plan re-run against the same file describes the newer rounds, not the recorded
ones.

### What `add` actually does

`models = add − (models that ANSWERED in that session)`. Naming a model the
round already holds used to be *safe* — it was dropped with a printed note and
the plan resolved to the newcomers. **It now refuses**, and needs `--force`.

The old behavior was convenient and it swallowed the signal. An extend naming a
model that already answered is much more often a plan that should have been a
new round than an operator leaning on the filter, and the filter hid the
difference until the round came back. `--force` restores it exactly — the
listed models are skipped, never re-run — so nothing is lost but the silence.

Omitting `add` falls back to `lineup`, and omitting both falls back to the saved
bucket preset, which is usually not what you want here.

### The other refusal: a round that has been versioned up

An extend answers the version the round answered. If the challenge has since
been versioned up, the addition therefore answers a prompt the challenge no
longer asks — correct by the pinning rule, and invisible on every screen that
shows the round. That combination is rarely what was meant, so it stops:

```
item 1: session de3a4cfb… answered v1.0, but "turn-two-cards" is live at v1.1.
Models added now would answer v1.0 — the round stays one comparison, which is
right for a rewording and wrong for a real edit. Pass --force to extend it
anyway, or make this a new round on the live prompt.
```

Both readings are real, which is why this asks rather than decides. A prompt
reworded for clarity is the case where extending is right and a second session
would split the comparison for nothing. A prompt whose *task* changed is the
case where the extend is a quiet error. Only the operator knows which.

A model whose only run in the session **failed** is fair game and will be
re-attempted: that is a repair, and naming it is how you ask for one.

### The trap: a run that is recorded as completed but is empty

The filter is on `status`, not on whether an answer exists. A run that streamed
nothing but reasoning and then died on a provider timeout is written as
`status: "completed"` with `finishReason: "error"` and empty content — so
`extendSession` sees the model as present and refuses to add it, and the round
keeps a blank column forever.

That is exactly what the live `qwen/qwen3.8-27b` attempt left behind. The fix is
to record the run as what it was before extending:

```ts
await prisma.run.update({
  where: { id: "<runId>" },
  data: { status: "failed", errorMessage: "Cut off by the provider after 30 minutes…" },
});
```

Then the extend picks the model up as a repair. Prefer this to deleting the row:
the failed attempt is a true fact about that round, the Arena's session restore
keeps **one column per model and lets the later run supersede** the earlier one,
so a repaired round shows the good answer without the history being edited.

Worth a look before every extend: `finishReason: "error"` on a `completed` run,
or a completed run with zero response characters, means the round has a hole in
it that this filter will happily preserve.

### Giving the newcomer a different budget

`maxTokens` on the item overrides the challenge's `defaultMaxTokens` — the
example sets 64,000 (the `MAX_OUTPUT_TOKENS_CEILING`) because the model in
question spends enormous numbers of tokens thinking before it writes anything.

**Be deliberate about it, because it is a thumb on the scale.** The round's other
entrants answered under the challenge's budget; an override hands the late
arrival a bigger allowance than the models it is being compared against, and on
these four rounds `qwen/qwen3.8-2.4t-a95b` had hit `finish_reason: "length"`
under the smaller one. That may still be the right call — an empty answer caused
by a budget nobody tuned for this model measures nothing — but it is a difference
between columns, and it belongs in whatever gets said about the results. Leave
`maxTokens` out to give the newcomer exactly what the round gave everyone else.

**How that example actually came out**, because it is the more useful lesson:
doubling the budget was not enough. Two of the four runs spent all 64,000 tokens
reasoning and returned an empty answer at `finish_reason: "length"`; the other
two answered well inside it. A model that thinks 40,000 tokens before writing
anything does not have a budget you can fix by adding a bit — check the run's
reasoning tokens against its answer length before assuming a bigger number is
the lever.

### Reading the result

The ledger says `"status": "done"` for a run that produced **nothing**, and the
summary line prints `1/1 done`. Both are telling the truth about the *call* — it
returned, it was billed, it was persisted — and neither is a claim about whether
there is an answer in it. `costUsd` is the tell that comes for free: a run that
cost exactly the item's worst-case estimate spent its whole ceiling, which for a
reasoning model usually means it never got to the answer.

So an extend is not finished when the batch exits. Open each round, or query the
runs for `finishReason` and the answer length, before treating the columns as
results.

## 6. Input media

| Item says | What happens |
|---|---|
| `"input": "S:/frames/car-07.jpg"` | Uploaded to S3 **once** via `storeBuffer`, and every model in the item gets that one URL. Kind (image/video/audio) comes from the extension. |
| `"inputUrl": "https://…"` | Used as-is. |
| either one, given a **list** | All of them attach to the same prompt, in the order written. |
| points at a session | The session's `role: "input"` artifacts are reused — already on S3, so no upload at all. |
| nothing, on a prompt-only challenge | Correct; attaching input to one is an error. |
| nothing, on a challenge that needs it | Refused during resolution, before anything is spent. |

Frame *grabbing* stays interactive — scrubbing a video to the exact frame is a
human judgment and the Arena is where it belongs. What the runner adds is the
batch-friendly form of the same thing: point items at stills you exported
beforehand, and a whole episode's worth of vision rounds can be produced offline.

**Several stills on one prompt is a runner-only capability.** `executeRun` and
`runModel` always took a list; the Arena's attachment model holds exactly one
grabbed frame, so before this the list could never have more than one thing in
it. `where-was-this` is the challenge that needed it — twelve photographs in a
single message, scored as twelve rows against twelve known coordinates — and it
cannot be run from the Arena today for that reason.

Two things follow from the order being meaningful. Uploads happen in plan order
so the models see them in plan order; and `readSession` sorts restored inputs by
the ordinal in their `Input image n` label, because plain id or label sorting
gives 1, 10, 11, 2 and would silently re-shuffle a twelve-image round on re-run.
A prompt that numbers its attachments — and one addressing twelve photographs
must — is relying on both.

Several *clips* is still refused during resolution. Nothing else in the app
sends two videos, and quietly becoming the first thing that does is not a
behavior to discover at runtime.

## 7. Everything is resolved before anything is spent

Every item is resolved to the point where the only remaining step is to spend
money — challenge exists and is not manual-only, version exists and has a
prompt, lineup is non-empty, input is present and of the right kind, effort is on
the ladder — and **any failure aborts the whole plan with nothing run**. A typo
in item six must not be discovered after items one to five have been paid for.
The messages name the fix; see the header of `batch-run.ts` for the list.

**The effort a plan asks for is not always the effort that goes out.** `effort`
(plan-level, overridable per item) is validated against the ladder during
resolution, but `resolveReasoningEffort` then drops it, per model, for anything
the catalog says takes no reasoning parameter — and the run row honestly records
`null`. The item header prints the *ask*, so from 2026-08-17 each run that had
its effort dropped prints a `!` line naming the model and pointing at
`pnpm db:sync-models`. Before that, a plan saying `"effort": "low"` printed
`effort low` and nothing ever disagreed, whether or not a single model got it.
The Arena has always said this before the fact ("reaches 5 of 8"); a batch job
has no before.

**Claude Fable models must run at `"effort": "medium"`** (from 2026-11-09). An
item whose lineup holds any `claude-fable-*` model is refused at resolution
unless its effort is `medium`. Another effort, including none (`"default"` or
omitted), passes only when the plan's `name` or the item's `label` contains the
phrase `effort: high` / `effort: default` / etc., e.g. `"name": "Fable 5.2,
explicitly running with effort: high"`. Reason: Fable 5.2 with no effort set
spent all 128,000 output tokens thinking and returned nothing for $5.12. The cap
can't go higher and Fable rejects a separate thinking budget, so effort is the
only lever. The check is `fableEffortMissingPhrase` in `lib/reasoningEffort.ts`;
it reads the plan, so a challenge's own `defaultReasoningEffort` doesn't count.

Lineups resolve from `data/arena-preset.json` — the same file the Arena's
**Save** button writes — for the challenge's *bucket* (`presetBucketFor`), never
a global list. An image challenge inheriting the text lineup would be five
models that physically cannot answer it. An empty bucket is an error naming the
bucket, not a silent skip.

## 8. Money

The estimate is the Arena's worst-case formula with the same constants: every
model assumed to fill its whole output ceiling, `IMAGE_TOKENS_ESTIMATE` per
still, and the coarse per-second rates for clips (`ASSUMED_CLIP_SECONDS` when
the duration is unknown, which it always is here — nothing decodes video in this
process). Models with no pricing in the catalog are reported as uncounted rather
than counted as zero.

`maxSpendUsd` is **required** unless `--yes` is passed. The ceiling that actually
binds is the **per-item** one: before each item, `spent-so-far + that item's
worst case` must fit under the cap. A resumed plan carries its earlier spend into
the sum, because a budget for a plan means the plan.

**It is a strong bound, not a guarantee, and the batch path is where it broke.**
The estimate assumes a column cannot spend more than `maxTokens` of output. On
2026-08-21 `the-same-soldier +gpt-5.6-sol-pro` was submitted with
`max_tokens: 40000` and came back reporting `completion_tokens: 43998` —
`finish_reason: "stop"`, not `"length"`, and only 10,237 of it reasoning. The
item's worst case was $0.3017; it cost $0.3899, 29% over the number the gate had
cleared it against.

So `maxSpendUsd` bounds what a plan is *allowed to attempt*, and it is still the
right control for that. It does not bound what a batched plan *spends*. Two
mechanisms are now on record pushing real cost away from the estimate in opposite
directions — OpenRouter's routing coming in *under* the catalog price on the
synchronous path, and output overrun coming in *over* it here — so treat the
printed worst case as a planning figure and read the ledger afterwards.

The plan-wide total printed up front is **information, not enforcement**. It
assumes every model fills its entire output ceiling on every challenge, which
does not happen — the first coding batch's worst case was $8.25 against a
realistic $2.50 — so a plan over its cap is usually a plan that will finish well
under it. It prints a note and requires `--yes`; the loop still holds the real
ceiling.

**The trap that follows from that, worth knowing before you set a cap:** if the
guard stops the run before the last item, `--resume` will *not* rescue it. Resume
carries the earlier spend, so the same arithmetic refuses the same item forever.
Raising `maxSpendUsd` is the fix. Order items by ascending worst case so the
cheap ones are banked before the cap can bind, and put the output-heaviest
challenge last.

## 9. Failure, retry, resume, orphans

- **Retries.** Off unless the plan sets `retries` (default 0, since
  2026-11-09). With `retries: N`, whatever errored after the first pass is re-run
  up to N times in the same session id. Leave it at 0 for paid models: a run can
  error after its tokens were billed, and the retry is not covered by the
  per-item spend check, so one column can be paid for twice. A cut-off answer
  (`finish_reason: length`) is `completed`, not an error, and is never retried.
- **Stopping.** OpenRouter cannot cancel a request, so batch-run only stops
  between items (since 2026-11-09). Before each item it counts down
  `breakSeconds` (default 5, 0 turns it off); a stop during the countdown means
  the item never starts. `pnpm batch-stop <plan>` writes
  `data/batch-runs/<plan>.stop`, which the countdown checks, and is how a script
  or an agent stops a run. Ctrl-C with a request in flight lets it finish and
  stops before the next item; a second Ctrl-C quits and loses that answer.
  Killing the process (TaskStop, Stop-Process) pays for the in-flight request,
  throws the answer away and leaves the run row at "running". `--resume`
  continues a stopped plan.
- **Nothing aborts the batch.** A model that fails is recorded as a failed run
  and the item continues; an item is only `failed` in the ledger when it produced
  no answers at all.
- **The ledger** (`data/batch-runs/<plan>.json`) is rewritten after every item:
  which item ran, which session it produced, every run's id, status and cost.
  `--resume` skips items it lists as done. It is also how you find, weeks later,
  which session held which round.
- **Orphan sweep.** A run row is created before the model is called and settled
  only by the process that made the call. In the app that process is the dev
  server, which outlives any browser tab — here it is the script, and Ctrl-C
  would leave rows stuck at `running` forever, inflating every count that reads
  the session. Runs left running for over an hour are swept to `failed` at
  startup (`--no-reap` to skip); an hour is far longer than any completion, so
  anything past it was abandoned by definition.

### Picking up what a plan didn't finish: `pnpm batch-retry`

`retries` repairs a column **within** the run that produced it. When the whole
invocation is over and columns are still missing — a provider that 429'd all
evening, a plan that hit `maxSpendUsd` and stopped partway, a Ctrl-C — the
repair is a second invocation, and the obvious move is to run the same file
again. It does not work, and it is worth writing down why, because everything
about it says it should.

An extend re-attempts a model whose run **failed** (that is the promise above).
But naming a model that **answered** is a refusal, `--force` downgrades that to a
skip, and an item where *every* named model answered then resolves to *nothing to
add* — which is itself a resolution error, and §7 aborts the whole plan on one.
So `--force` on a half-finished plan refuses because of the items that **worked**:

```
$ pnpm batch-run batch-plans/stream-audit-2026-08-27-….json --force --dry-run

5 items could not be resolved — nothing was run:
  item 1: every model named is already in that round — nothing to add
  item 2: every model named is already in that round — nothing to add
  …
```

The fix is not another flag on `batch-run` — those refusals are load-bearing, and
each is protecting a real mistake. What was missing is a plan naming only the
columns still outstanding, so `pnpm batch-retry` writes one:

```
$ pnpm batch-retry batch-plans/stream-audit-2026-08-27-….json

   4. 04 BajaBlast        qwen/qwen3.8-flash  2 attempts: 429 … Alibaba (429)
  12. 12 TwoMusicGuys     z-ai/glm-5.3-flash  never attempted
  …
17 columns already answered, 11 columns outstanding across 6 items.

Wrote batch-plans/stream-audit-2026-08-27-….-retry.json
```

`--run` runs it; `--retries N` gives the repair pass more passes than the
original had, which is the lever for a provider that is rate-limiting. Plan- and
item-level settings carry across verbatim, so the repair answers under the same
budget, rung and version pin as the attempt it repairs.

Three things it gets right that a hand-written retry plan does not:

- **What counts as answered is `producedAnswer`, shared** — `scripts/roundStatus.ts`,
  imported by both scripts. `batch-run` refuses on this predicate and
  `batch-retry` selects on it; they are exact opposites reading one fact, and a
  second copy would bill twice on one side and silently drop a repair on the
  other. It is also why the empty-but-`completed` trap below does not reappear
  here: a column that returned nothing is outstanding, not answered.
- **It refuses while the batch is still running.** A column that lands between
  writing the file and running it makes the plan stale, and `batch-run` then
  refuses the whole thing — observed on the first version of this script, on the
  one item that happened to be mid-flight. Wait for the batch to finish.
  `--include-in-flight` is for runs stranded by a process that died, and the
  orphan sweep already handles those after an hour.
- **A `queued` column is never outstanding.** It is with the Batch API, already
  paid for, and lands via `pnpm batch-poll`; retrying it buys a second copy of
  one answer.

### Giving up on a slow batch: `pnpm batch-retry <plan> --sync --run` (2026-10-27)

OpenRouter batches cannot be cancelled (cancel 404s, DELETE 409s in flight), and
on 2026-10-26 four Opus 5.5 columns sat on the batch endpoint for 7+ hours while a
video was being recorded. `--sync` is the exit:

- every `queued` column the plan names is marked `failed` with an "Abandoned on
  the batch API (<batch id>)…" error, which makes it outstanding like any other
  failure;
- the retry plan is written as `<plan>-retry-sync.json` with `batchApi: false` on
  the plan and every item, and `maxSpendUsd` doubled (the cap was sized for half
  price).

The abandoned batch still completes and is billed at OpenRouter. `batch-poll`
selects on `status: "queued"`, so that late answer is not collected: abandoning
pays for the column twice. A plain `batch-retry` on a plan whose only missing
columns are queued prints the `--sync --run` command instead of "nothing to do".

The retry plan is a separate file so the original plan's **ledger survives** —
ledgers are keyed by plan path. It is gitignored for the same reason it is
regenerated rather than edited: it describes the round as of the second it was
written.

## 9a. The Batch API: half price, answered by morning

`--batch-api` (or `"batchApi": true` in the plan) sends a round's **expensive**
columns to OpenRouter's batch endpoint, which bills them at 50% of standard
per-token pricing and answers within 24 hours. The cheap columns still run
immediately. `pnpm batch-poll` collects the rest.

```
$ pnpm batch-run batch-plans/found-footage.json --batch-api --dry-run

   1. found-footage, fresh round        v1.0   6 models   ≤ $0.2556  + $1.40 batch (3)

  worst case ≤ $2.07 for 7 runs
  of which $1.40 is 3 columns on the batch API — half price, answered within 24h
  the same columns run now would be $2.81 — batching saves up to $1.40
```

**Which columns qualify is not a per-model choice the plan makes.** Two gates,
both in `shouldBatch`:

1. a `<model>:batch` row exists in the catalog, and
2. the model's standard output price is ≥ `batchMinPricePerM` (default `$3`/M).

The first is the load-bearing one. `pnpm db:sync-models` has been storing
`:batch` variants all along — 60 of 413 available models have one, nearly all
priced at exactly half — so the existence of that row is OpenRouter saying the
endpoint will take this model, which a price threshold alone cannot tell you.
`x-ai/grok-4.6` costs $6/M out and does **not** batch, because it has no variant.

The second gate is why cheap models keep answering now: halving two cents saves
a cent and delays the round until tomorrow.

### A `:batch` row is not always a discount

Checked while adding four newcomers to three coding rounds on 2026-08-21:
`thinkingmachines/inkling` **has** a `:batch` row, and it is priced at
`$4.05`/M out — *the same* as its synchronous endpoint — with input at `$1.00`/M
against `$0.95` synchronous. Batching it buys a 24-hour wait for slightly more
money. Its output price clears the default `$3` gate, so `shouldBatch` returns
true and the plan batches it unless told otherwise.

So gate 1 says the *endpoint* accepts this model, not that the *price* is
better. Until `shouldBatch` compares the two prices, the workaround is
`batchMinPricePerM` set above the model's output price — `5` on that plan, which
kept Inkling synchronous while leaving Sol Pro (`$15`→`$7.50`) and Fable 5
(`$50`→`$25`) on the batch endpoint. Worth a look at the `:batch` row's actual
pricing before trusting a saving the dry run reports.

Worth knowing that this concentrates almost perfectly. On the first
`the-weekend-found-footage-movie` round, the columns clearing both gates were
88% of the round's spend in three of nine columns.

### It is text-only, and that is the real limit

Validation rejects any image, audio, video or file content part, and rejects
`modalities` / `audio` / `image_config`. So every `vision-clip`, `vision-frame`,
`vision-image` and image-output challenge is out — which is most of the ones
worth watching. `text` and `code` challenges are in, which is 34 of 54.

An item that attaches input media is refused **during resolution**, with a note
printed in the dry run, and falls back to running synchronously rather than
failing. That gate matters more than it looks: OpenRouter validates
*asynchronously*, so a request it will not accept is still accepted at POST and
turns up hours later as a failed batch — the worst possible moment to learn that
a round never ran.

### Two things the docs do not say, settled by probe

- **Both the base slug and the `:batch` slug are accepted.** We send the **base**
  slug. `Run.model` is the grouping key for every leaderboard, ratings matrix and
  compare view, so recording a column as `anthropic/claude-fable-5:batch` would
  split one model's history in two everywhere it is counted. The discount comes
  from the endpoint, not the slug; the `:batch` row is read for estimates only.
- **`reasoning: { effort }` survives validation**, so a batched column asks the
  same question at the same effort as a synchronous one.

### What a batched run does NOT record

- **No duration — recorded as `null`, and it used to be recorded as `0`.**
  The interval between submission and collection is how long OpenRouter's queue
  was, not how long the model took. Reporting nine hours beside another column's
  nine seconds would invite exactly the wrong comparison, so a batched run
  reports no duration at all.

  Until 2026-09-10 the *intent* was that and the *arithmetic* was not:
  `persistFirstTurn` computed `completedAt - (startedAt ?? completedAt)`, and the
  deliberate `startedAt: null` turned "unknown" into a hard **0** — which every
  screen rendered as `0.0s`. A batched column claimed the fastest answer in the
  round. It is now null, which is already what every read site renders as "—",
  and the run page and the deck's speed slide say "batched — not timed" outright.

  **There is no honest number available, and that was settled by probe, not
  assumed.** All three candidate sources fail:

  - `GET /api/v1/generation?id=…` returns `latency`, `generation_time` and
    `moderation_latency` as **null** for any generation whose `origin` is
    `"batch-api"`. That endpoint is where a synchronous run's real inference
    time would come from; for a batched one it is empty.
  - The batch object carries `created_at` and `finalized_at`. That span is
    submission → last request finished: queue wait included, and batch-wide, so
    it cannot be attributed to one request.
  - The result body's `created` is stamped by the upstream provider and does not
    mean the same thing across providers. Over eight real batches,
    `finalized_at - created` implies 3–79 tok/s for `openai/gpt-6-astra`
    (plausible) but **784 and 1141 tok/s** for `anthropic/claude-fable-5.1` — for
    Anthropic that field is the completion stamp, not a start. Unusable.

  If a per-request timing field ever appears in the batch result, this is the
  place to wire it in. Until then, "not measured" is the only true thing to say.
- **Cost is per-result where the provider gives one**, and otherwise computed
  from that run's tokens against the `:batch` price. The batch-level `usage.cost`
  covers every request in the submission, so charging it to one run would be a
  fabrication. `batch-poll` prints the batch total alongside, for reconciliation.

### `maxSpendUsd` deliberately does not cover batched columns

The cap was a real guarantee because an item's true cost can never exceed its own
worst case, checked against money already spent. A batched column breaks both
halves — it is committed at submission and its cost is not known until it is
collected, hours later, in a different process. Enforcing against a guess would
keep the name and lose the guarantee.

What holds the line instead is `maxTokens`: per-column, set by the challenge,
enforced by the provider. A batched column cannot outrun its own output ceiling,
and the estimate prices every one of them as though it filled it.

## 9b. Collecting batched columns

```
pnpm batch-poll                  # one sweep, then exit
pnpm batch-poll --watch          # keep sweeping until nothing is outstanding
pnpm batch-poll --watch=180      # ...every 180 seconds (default 300)
```

It takes no arguments and holds no state, which is the point. What is
outstanding is a **query** — `Run.status = "queued"` — not a file that has to be
kept in step with reality, and every request was submitted with `custom_id` set
to the id of the run it answers, so a result addresses its own row. Nothing about
a queued run depends on the submitting process still being alive, which is why
`batch-run` does not sit and wait for a 24-hour window.

Settling is **idempotent**: a run that is no longer `queued` is left exactly as
it is, so sweeping twice is safe and sweeping a batch that was already collected
writes nothing.

Four things it is worth knowing that it does:

- **It collects Round Reviews too.** A review whose judge went to the batch
  endpoint is `SessionReview.status = "queued"`, and the same sweep settles it,
  for the same reasons — it is a request with a `custom_id` and a 24-hour
  window, and the process that submitted it is long gone. Reported on its own
  line, never folded into the column counts: a review is not a run and never
  appears in a leaderboard. Most reviews land without this script being run at
  all, because `GET /api/reviews` collects on the Arena panel's own poll; this
  catches the ones fired and then walked away from. See §14 of
  `docs/design/20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md` for when a review batches.
- **A batch it cannot fetch is left queued.** Failing rows over a network blip
  would lose answers already paid for.
- **A `failed` / `expired` / `cancelled` batch fails its runs**, with the batch's
  own status in the message — those results are null and always will be.
- **It sweeps runs that were queued but never submitted.** `prepareRunForBatch`
  writes the row, then submits, then records the batch id; a process killed in
  that window leaves a run nothing will ever answer. This is the only thing that
  notices, because the orphan sweep in `batch-run` deliberately does not touch
  `queued` — a run legitimately waiting out 24 hours has to survive it.

### `queued` is its own status, and that is load-bearing

Not a long-lived `running`. Two reasons, both real:

- the orphan sweep sets any run left `running` for over an hour to `failed` —
  correct for a dead process, catastrophic for one waiting out its window;
- every screen in this app selects `status: "completed"`, so a queued run is
  inert in leaderboards, reviews, head-to-head and the compare gallery until its
  answer actually lands.

A restored Arena round shows a queued column as **in flight** with a note saying
where it is, rather than as an error — `RunResult.queuedNote`. It maps onto the
`running` status, which is the truthful mapping and the one every existing
`status === "done"` filter already handles correctly.

## 10. Notes for whoever changes this next

- **`import "dotenv/config"` must stay the first import.** `lib/openrouter`
  builds its OpenAI client at module load and reads `OPENROUTER_API_KEY` there,
  so anything that imports it before the env is loaded gets a client with an
  empty key.
- **`tsx` resolves the `@/*` alias**, which is why the script imports the real
  libraries instead of a relative-path copy. No dev server is involved at any
  point — an HMR reload or a stray file save cannot kill a batch.
- **`DEVLOG_QUIET=1`** silences `devLog` (set unless `--verbose`). Without it the
  per-run trace and the upstream error dumps bury the progress lines the operator
  came back to read. Nothing is lost: the runner prints each failure, the ledger
  records it, and the `Run` row keeps the message and the raw error meta.
- **The `Run.arenaSessionId` grouping is load-bearing.** If you add a surface
  that groups a round differently, batch rounds are where it will show up wrong
  first, because they are the only rounds nobody watched being made.

## 11. Not built yet

- **Firing the Round Review.** The judge lives inside `POST /api/reviews` and
  needs the same extraction `executeRun()` got before it can run headlessly.
  This is the highest-value next step by a distance: coming back to finished
  *decks* rather than finished columns is most of the point of running
  unattended. The summary prints each round's arena URL in the meantime.
- **A plan-builder UI.** Challenge checkboxes, the existing model picker, a live
  estimate, saving to `batch-plans/*.json`. Hand-written plans are short, but
  model ids are long and typo-prone.
- **A progress screen.** The ledger file is already the data source; it wants a
  read-only `/batch` page. It now has a second reason to exist: outstanding
  batch columns are a query (`status: "queued"`) and nothing surfaces them
  except running `pnpm batch-poll`.
- **Batching a whole plan into one submission per model.** Today each item
  submits its own batches, which keeps the runner's shape (items in order, an
  item's money committed at the item) at the cost of more batches than strictly
  necessary. One submission per model across the whole plan would be fewer
  round trips; it would also move every item's commitment to the front, which
  is the trade to think about before doing it.
- **Batch over a folder of inputs.** One item per file in a directory. `"input"`
  now takes a list, but a list is *one* round with many attachments — the
  opposite of what this wants, which is many rounds of one.
- **Multi-image in the Arena.** `RunAttachment` is built around a single grabbed
  frame (`ArenaView.tsx`), so a challenge like `where-was-this` can be run by the
  batch runner but not reviewed as a live fan-out. Restoring such a session in
  the Arena shows the first image only.
