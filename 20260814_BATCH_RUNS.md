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
the unit.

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

## 5. Input media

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

## 6. Everything is resolved before anything is spent

Every item is resolved to the point where the only remaining step is to spend
money — challenge exists and is not manual-only, version exists and has a
prompt, lineup is non-empty, input is present and of the right kind, effort is on
the ladder — and **any failure aborts the whole plan with nothing run**. A typo
in item six must not be discovered after items one to five have been paid for.
The messages name the fix; see the header of `batch-run.ts` for the list.

Lineups resolve from `data/arena-preset.json` — the same file the Arena's
**Save** button writes — for the challenge's *bucket* (`presetBucketFor`), never
a global list. An image challenge inheriting the text lineup would be five
models that physically cannot answer it. An empty bucket is an error naming the
bucket, not a silent skip.

## 7. Money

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

## 8. Failure, retry, resume, orphans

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

## 9. Notes for whoever changes this next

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

## 10. Not built yet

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
