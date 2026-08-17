# Batch runs — challenges answered with nobody watching

`pnpm batch-run <plan.json>` runs a lineup of models against a collection of
challenges, unattended. Reference notes for anyone about to change it. Written
so a fresh session can extend it without re-deriving the design.

Files:

| File | Role |
|---|---|
| `frontend/scripts/batch-run.ts` | The whole runner. Plan parsing, resolution, estimate, the loop, the ledger. |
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
  "retries": 1,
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

`models = add − (models with a completed run in that session)`. Anything already
answered is dropped with a printed note rather than re-run, so naming the whole
lineup instead of just the newcomer is *safe* — it resolves to the same thing.
Omitting `add` falls back to `lineup`, and omitting both falls back to the saved
bucket preset, which is usually not what you want here.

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
behaviour to discover at runtime.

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
worst case` must fit under the cap. Since an item's real cost can never exceed
its own worst case, that is a genuine guarantee rather than a hope. A resumed
plan carries its earlier spend into the sum, because a budget for a plan means
the plan.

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

- **Retries.** After the first pass, whatever errored is re-run (`retries`,
  default 1). A free endpoint returning 429 mid-batch is the ordinary case; the
  retry is free when it fails and saves the round when it works. Retries reuse
  the same session id, so they land in the round they repair.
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
  read-only `/batch` page.
- **Batch over a folder of inputs.** One item per file in a directory. `"input"`
  now takes a list, but a list is *one* round with many attachments — the
  opposite of what this wants, which is many rounds of one.
- **Multi-image in the Arena.** `RunAttachment` is built around a single grabbed
  frame (`ArenaView.tsx`), so a challenge like `where-was-this` can be run by the
  batch runner but not reviewed as a live fan-out. Restoring such a session in
  the Arena shows the first image only.
