# Authoring a challenge — the pre-flight list

Read this before adding a challenge here or through `/new`. Every item on it is
something that has already gone wrong on camera once.

One note up front, in case you are asked to set up a brand new challenge: The challenge title and slug has to represent clearly what the challenge is about, and be easily remembered and recognized. Don't name a challenge that involves coding a pool tournament score board "Last One Standing." Name it "Pool Tournament Scoreboard". Try to have at least three words in the challenge title / slug, so it's not too general. 

---

## 0. Put it in the right kind of category

**In the app, a homepage-visible category is a `Benchmark`, not the
challenge's `category` field.** This is an easy naming trap because both are
groups of challenges, but they have different jobs and live in different
places.

| What the user means | Data model | What appears in the UI | What to do |
|---|---|---|---|
| "Create a category", "make a Knowledge category", or "put it on the home page" | **Benchmark** — the themed suite that owns challenges | Its own card on `/`; its Overview, Challenges, Runs and Compare pages | Create the benchmark, create a matching defs file, then create the challenge under it |
| "Give this challenge a subcategory/label" | `Challenge.category` — a free-form secondary label | Metadata only; do not expect a homepage card or a new suite | Set the entry's lowercase, hyphenated `category` value, e.g. `"cultural-knowledge"` |

When a request uses only the word **category**, use the surrounding UI intent to
resolve it. A request to see it beside Coding, Home Turf, or the other homepage
cards means **a new Benchmark**. A request to classify or tag a challenge within
an existing suite means the `category` field. If neither is clear, ask before
writing to the database; creating a benchmark changes the app's top-level
navigation, while a label does not.

### Creating a homepage category (Benchmark)

1. Choose a stable lowercase slug, a title, a short description, and optionally
   a card color. The title is what the user sees; `knowledge` / `Knowledge` is
   the ordinary pairing.
2. Create the row before the challenge, because `create-challenges` resolves
   the benchmark slug and refuses an unknown one:

   ```sh
   pnpm create-benchmark knowledge "Knowledge" \
     "Tests broad factual knowledge, biographical accuracy, cultural awareness, and exact constraints." \
     --color "#0ea5e9"
   ```

3. Create `challenge-defs/<benchmark-slug>.json` with
   `"benchmark": "<benchmark-slug>"`, shared defaults, and that suite's
   challenges. Prompts and judge notes remain in the shared `prompts/` and
   `judge-notes/` directories; the defs file is the ownership record.
4. Run `pnpm create-challenges challenge-defs/<benchmark-slug>.json` and check
   that the new homepage card and its Challenges page show the expected count.

Do not put a new broad subject such as Knowledge into an existing benchmark just
because its first challenge happens to fit there. `Home Turf`, for example, is
a specific premise about models on their own cultural ground; it is not a
catch-all for factual recall.

### Moving a challenge between homepage categories

**Check the run count first.** `create-challenges` uses the benchmark only when
it creates a row; `--update` deliberately does not change `benchmarkId`.

- **No runs:** delete the incorrectly placed row and recreate it from the defs
  file under the intended benchmark. This preserves the honest initial version
  number — the new row is v1.0 — and is safe only after confirming that its run
  count is zero. Keep the prompt, judge notes, checker, and slug; move only the
  entry to the new defs file.
- **One or more runs:** never delete the row. Its runs, turns, artifacts and
  reviews cascade on delete. Move the benchmark relation in the database or
  Studio, then run `pnpm create-challenges <new-defs>.json --update` to sync
  the remaining metadata. Confirm the old suite's count fell and the new
  suite's count rose, and open the challenge at its new URL.

For either path, run `pnpm check-prompt-drift <defs>.json` before and after the
move. This catches the otherwise unrelated mistake of replacing a newer UI
prompt while correcting its location.

---

## 1. Pick the token budget. This is not optional.

**`defaultMaxTokens` is the number that decides whether your challenge measures
the models or measures the harness.**

Reasoning tokens come out of the *same* `max_tokens` allowance as the answer, and
they are spent **first**. A model that needs 4,000 tokens to think and 6,000 to
answer, given 8,000, does not give you a short answer — it gives you **nothing**,
with `finish_reason: "length"` and an empty `content`.

That is not a hypothetical. `translate-video-titles` v1.0 asked nine models for fifty rows
of JSON at the 8,000-token default:

| Entrant | What happened |
|---|---|
| `qwen/qwen3.8-max` | 8,002 output tokens, **all** reasoning, empty answer |
| `meta/muse-spark-1.2` | 8,000 output tokens, empty answer |
| `google/gemini-3.5-flash` | stopped mid-JSON at row 4 of 50 |
| `openai/gpt-5.6-terra` | finished — 5,832 tokens |
| `upstage/solar-pro4` | finished — 1,610 tokens |

Three of five "failed". None of them failed. The round was unscoreable and the
Round Review of it was rebuilt from a truncated reply. One number.

**How to pick it:** write the answer you are asking for, count it, multiply by
four to five for a reasoning model's thinking, then round up generously.

| Budget | The shape of answer it covers |
|---|---|
| 8,000 | a verdict, a paragraph, a short structured reply |
| 16,000 (default) | a long essay, a code file, a page of HTML |
| 32,000 | a structured batch — tens of rows of JSON |
| 48,000 | a big batch *plus* a reasoning model's thinking |

An unused ceiling is free — billing is per token produced, not per token allowed.
The only cost of setting it high is a scarier worst-case estimate in the arena.
A ceiling hit too early costs the whole round and looks like a model failing.

**Also set `reviewMaxTokens`** if the answers are long. The Round Review judge
reads every answer in the round and writes a deck; its own thinking is billed
against that ceiling too. Default is 32,000, and it is the one ceiling worth
setting recklessly high: the judge reads every answer in the round, so a truncated
deck is discovered only after you have paid for all of that input again.

**Sanity check before recording:** run the challenge on **one** cheap model, look
at the column's token pills, and confirm nothing says `⚠ cut off`. If the
`out` count lands within ~20% of the ceiling, raise it.

### `defaultReasoningEffort` — the other half of the same decision

Absent (the default) means the app sends **no `reasoning` field at all**, so each
provider's own default effort applies. That is the honest baseline and what most
challenges should stay on: it is what anyone gets who just uses the model, and it
is what every run recorded before 2026-08-14 did.

Set a rung (`none | minimal | low | medium | high | xhigh | max`) when you want
the round *declarable* — "every model here was asked for `high`" is a sentence
you can say on camera and defend afterwards. What it does **not** buy is
comparability: one vendor's "high" is not another's in tokens, time or money.

Two things to know before you set one:

- **It is spent from `defaultMaxTokens`, first.** Pinning `max` on a batch
  challenge with an 8,000-token budget re-arms the failure at the top of this
  page, deliberately. Raise the budget with the rung.
- **`none` can fail the request outright.** Measured 2026-08-14: GPT-5.6, Qwen3.7
  and Claude Sonnet 5 accept it; Gemini 3.6 Flash and Grok 4.6 return HTTP 400
  ("Reasoning is mandatory for this endpoint and cannot be disabled") and the run
  fails rather than falling back — on purpose, so a run is never recorded as
  something it wasn't. Use `minimal` if you want short thinking from everyone.

The effort a run was actually sent is recorded on `Run.reasoningEffort` and shown
on the run detail page (as "provider default" when none was sent). The reasoning
*token count* beside it is a different fact: it says how hard the model thought,
never who decided.

**`reviewReasoningEffort` is the judge's own rung**, and it is a separate setting
on purpose. The entrants' effort is part of what you are measuring; the judge is
the instrument doing the measuring, and it can think harder than the models it
reads. This is the one worth raising: the judge reads every answer in the round
and there is no cheap retry. Its thinking is spent from `reviewMaxTokens`, first.

## 2. One challenge, one job

`translate-video-titles` v1.0 asked for fifty translations **and** a ranked top five **and**
a ranked bottom five. Three jobs, one score, and the score could not say which
one the model was good at — plus every extra job is more output tokens fighting
for the same ceiling as §1. The ranking half became `worth-a-click`, its own
challenge in its own category, and both got sharper.

If the `details` block needs two separate scoring rubrics, it is two challenges.

## 3. State the output contract, then make it checkable

Say the exact shape, say it twice (once in the rules, once as a literal example),
and forbid the fence explicitly — models fence JSON anyway, and the arena's JSON
view strips one, but *prose* around the JSON is a real failure and must be visible
as one.

Then write the mechanical checker. `scripts/check-video-titles.ts` is the pattern:
it decides the envelope (does it parse, are all the rows there, are the ids
intact) and refuses to decide the interesting parts. Three verdicts —
`ok` / `MISS` / `read` — with `read` a first-class answer meaning *a human decides
this one*. A checker that pretends to score judgment is worse than no checker.

## 4. Build the answer key at the same time as the prompt

`challenge-defs/assets/*.json` holds, per row: the verbatim input, what it traps
for, and what the cheap baseline made of it. Without it, scoring on camera is
recall. With it, the grid of traps × models **is** the graphic.

If the inputs are live URLs, re-check liveness before recording (the corpus is
~18% dead; oEmbed 200/401 = alive, 404 = gone).

**If the answer key can hold the truth, the checker can score the substance.**
Every checker before `where-was-this` decides envelopes only, because "is this a
good translation" is a judgment. `where-was-this` has the camera's own GPS fix
per row, so `check-where-was-this.ts` scores distance — and then still refuses to
score the `evidence` sentence, which is the part that says whether the model
reasoned or guessed a big city. The line has not moved: the script does what is
arithmetic and stops.

**Run the baseline before you write the difficulty claims, not after.** That file
described row 12 as unplaceable; the first cheap model put it 6.4 km away. The
claim was written from the picture and it was wrong, and it would have been wrong
out loud on camera. One run of one cheap model per challenge, recorded into the
key, is what stops that.

### Vision challenges

Set `"type": "vision"` (not `image`, which means image *generation*). The prompt
is text; the pictures ride alongside it as attachments, so a defs file cannot
carry them — `Challenge` has no media column and never gets one. What runs it:

- **the Arena** — one image, grabbed or uploaded, per round;
- **`pnpm batch-run`** — `"inputUrl"` / `"input"` take a list, so a whole batch of
  stills lands on one prompt. This is the only path for more than one image.

A multi-image prompt must number its attachments and say the order out loud
("photograph 1 is the first attachment"), then echo those ids back per row. That
ordering is load-bearing and it is also a thing being measured: a model that
loses count answers row 5 with row 6's picture, which looks exactly like a
geography failure and is not. Have the checker test for a rotation before it
believes a distance.

## 5. Version deliberately

A changed prompt bumps the version and needs a `changeNote` — the script and the
route both refuse without one. Choose the counter honestly:

- **minor** — a refinement. Old runs still answer the same question.
- **major** (`"versionBump": "major"` in the defs file) — a reworked task. Fifty
  rows to twenty-five is major: averaging v1 and v2 scores would be comparing
  answers to two different questions.

None of `defaultMaxTokens`, `reviewMaxTokens`, `defaultReasoningEffort` or
`reviewReasoningEffort` bumps anything. They don't change what was asked — only
how much room there was to answer it, and how hard the model was asked to think
about it.

## 6. Start private

`"visibility": "private"` in `defaults`. Nothing reaches the public site until
`pnpm db:publish-snapshot`, and a challenge being prepared for a recording — its
prompt included — should not be readable before the video is out. Flip it on
`/publish` when it airs.

## 7. Renaming a challenge

A slug is a filename, a URL, a batch-plan key and the database's only handle on a
challenge, all at once — so a rename is a list, not an edit. **`create-challenges`
matches on slug and nothing else.** Change the slug and re-run it and you get a
*second* challenge; the old row stays in the database with the old prompt, which
is what the dev dashboard goes on showing you.

Two traps before the list. A **title-only rename is a slug rename too** unless the
entry has an explicit `slug` — the script derives one with `slugify(def.slug || def.title)`.
And grep for the old **title** as well as the old slug; prose quotes titles.

**Files**

- The defs entry: `slug`, `title`, `promptFile` — and `judgeNotesFile` if it has one.
- `git mv challenge-defs/prompts/<old>.md <new>.md`, so the diff reads as a rename
  and the prompt keeps its history. The prompt is the experiment; its provenance
  is worth two extra characters.
- Anything else named after it: `challenge-defs/judge-notes/<slug>.md`,
  `challenge-defs/assets/<slug>.json`.
- `scripts/check-<slug>.ts` — the filename, its `CHALLENGE_SLUG` constant, **and**
  the `check-<slug>` entry in `package.json` and its section in `scripts/README.md`.
- `batch-plans/*.json` — every `"challenge": "<old-slug>"`. A plan left pointing at
  a slug that no longer exists fails at the lookup, which is the cheap outcome. A
  plan pointing at an orphaned duplicate row is the expensive one: it runs, it
  bills, and it asks the old prompt.
- `description` and `details`, which is not housekeeping — a rename usually follows
  a rewrite, and these drift silently. `the-weekend-found-footage-movie` was still
  described as a poster who "asks only how to make the scares land" after the
  rewrite had him explicitly asking what could screw them later. That sentence was
  the whole premise of the challenge and it had stopped being true.

**The database** — the one step with no script, and the right move turns on a
single number: has it run?

*No runs yet*, which is the usual case because a rename usually means the title
was wrong before recording: **delete the row and re-create it from the defs file.**
Then v1.0 *is* the prompt you are about to record, rather than a v1.1 whose v1.0
nobody ever answered.

```sh
pnpm db:studio     # Challenge → old slug → confirm runs is empty → delete the row
pnpm create-challenges challenge-defs/<file>.json    # re-creates it: new slug, v1.0
```

*It has runs*: **never delete.** Every relation on `Challenge` is
`onDelete: Cascade` — runs, turns, artifacts, head-to-head votes and session
reviews all go with it, in one quiet transaction. Rename the slug in place
(`pnpm db:studio` → Challenge → edit `slug`) and then `--update` the rest. Runs
are attached by id, so they follow the rename on their own. If the prompt changed
too, §5 still applies: a `changeNote`, and an honest counter.

**Then check**

- `pnpm create-challenges <defs> --update` should print `~ <new-slug> — updated
  (metadata only)`. "metadata only" is the proof that the file on disk and the row
  in the database hold the same prompt. A version bump there means they don't.
- Open it in the dev dashboard, at the new URL, and read the prompt on the page —
  not the file. That is the check that catches a rename that half-landed.
- If it was ever public: the old `/challenges/<old-slug>` URL dies at the next
  `pnpm db:publish-snapshot`, which wipes the remote tables and re-inserts, so
  nothing stale survives to redirect. Fix whatever points at it — video
  description, pinned comment, notes. A rename after the video is out costs a dead
  link; before it costs nothing.

## 8. A prompt has two homes. Check which one is newer, first

`challenge-defs/prompts/<slug>.md` is in git. `Challenge.openingPrompt` is not —
and the challenge edit form writes straight to it. Editing a prompt in the app is
a good thing to do; it is where a prompt gets fixed between takes. What it leaves
behind is a markdown file that is now the **older** copy, with nothing on any
screen saying so.

`create-challenges --update` reads the markdown file and files any difference as
a new version. Against a stale file it therefore **reverts the UI edit** — and
prints `prompt bumped to vX.Y` while doing it, which reads like progress.

That is not hypothetical. On 2026-08-21 one `--update` on `clip-audits.json`
reverted `stream-audit-consultant` from its v1.3 UI edit and `ad-teardown` from
v1.5 and v1.6 — a deliberate "less whimsical prompt" pass — filing both old texts
as new versions. They came back only because `ChallengeVersion` snapshots the
prompt and nothing had answered the bad versions yet. An hour later, a recorded
round would have been asked a question its author had already retired.

**`--dry-run --update` does not catch this.** It prints "would update" for every
row and never says which prompts it is about to bump.

```sh
pnpm check-prompt-drift                      # all defs files, read-only
pnpm check-prompt-drift clip-audits.json     # one of them
pnpm check-prompt-drift --sync               # write the app's text down to the markdown
```

On a `DRIFT` finding: sync down, **commit that on its own**, and only then make
the edit you came to make — on top of what the app actually holds. The back-sync
diff is the record of what was changed in the UI and is worth reading before it
disappears into a larger commit.

One thing the checker cannot cover: `details`, `description` and the token
budgets are **not versioned**, so there is no snapshot to recover them from. A
stale defs file overwrites those silently and permanently. Only `openingPrompt`
has a safety net.

---

## The defs file, in full

```jsonc
{
  "benchmark": "real-life-challenges",     // slug, must already exist
  "defaults": {                            // merged under every entry
    "type": "text",
    "mode": "automatic",
    "chainMode": "single",
    "scoringMethod": "subjective",
    "maxScore": 100,
    "visibility": "private"
  },
  "challenges": [
    {
      "slug": "worth-a-click",
      "title": "Worth a click",
      "category": "audience-instinct",
      "description": "One list-friendly paragraph. Markdown.",
      "promptFile": "prompts/worth-a-click.md",   // relative to THIS file
      "details": "The scoring guide. Markdown. Long is fine — it is the thing you read on camera.",
      "defaultMaxTokens": 24000,                  // §1. Do not skip.
      "reviewMaxTokens": 24000,
      // Omit either for the provider's own default (the usual choice for
      // entrants). A rung makes the round declarable, not comparable — and is
      // spent from the budget above it, first. See §1.
      "defaultReasoningEffort": "high",     // the entrants
      "reviewReasoningEffort": "high",      // the judge — a separate decision
      "changeNote": "Required by --update when the prompt text changed",
      "versionBump": "major"                      // §5. Omit for a minor bump.
    }
  ]
}
```

```sh
pnpm create-challenges challenge-defs/real-life-challenges.json --dry-run
pnpm create-challenges challenge-defs/real-life-challenges.json
pnpm create-challenges challenge-defs/real-life-challenges.json --update
```

Existing slugs are skipped unless `--update`. Nothing is ever deleted.

## Composite challenges

A composite challenge is one challenge holding several short questions, for models too small or too tightly capped to answer a full coding round. `small-models` is the benchmark, and `python-quick-ten` is the model to copy.

Each question goes out alone with a fresh context, and every model gets the same protocol. A run holds questions × takes turns, and `maxTurns` is that product.

To add a topic:

1. Write `prompts/<slug>.md`: shared instructions, then each question after a line holding only `===PART===`.
2. Add the entry to `small-models.json`. Set `maxTurns` to questions × takes.
3. Write `assets/composite/<slug>.ts`, with one part per question in the same order. Give each part a `reference`, plausible `wrong` answers, and `alternates` wherever a second approach is valid. A new language also needs a grader in `scripts/composite/` and a branch in `scripts/check-composite.ts`.
4. Run `pnpm check-composite <slug> --self-test`. Every correct answer must pass and every wrong one must fail.
5. Run models of very different sizes before a lineup, and read `--failures`, to find out whether the questions separate them and whether the misses are fair.
6. Run with `pnpm composite-run batch-plans/<plan>.json --dry-run`, then without `--dry-run`. Copy `small-models-pinned-2026-11-04.json`: each entrant names a model, a host tag from OpenRouter's `/models/{id}/endpoints`, and optionally a thinking rung. `pnpm batch-run` also works but does not pin hosts.
7. Grade with `pnpm check-composite <slug> --new --write`. Results appear at `/benchmarks/<benchmark>/scoreboard`.
8. If a run reached its spend cap or lost questions to provider failures, run `pnpm composite-run <plan> --fill` and grade again. The cap skips the last questions, which are the hardest, so a capped score covers an easier set and does not compare with a full one.

Four graders exist. Python runs the answer against tests in Docker. Rust compiles the answer with its tests in Docker, so a compile error fails it. Tailwind compiles and measures the answer in headless Chrome. JSON (`gradeJson.ts`) parses the answer and hands it to the key's `check` function, for topics answered with data, such as `aws-quick-ten`. Where several documents are correct, a check should evaluate behavior over a table of cases, as `scripts/composite/awsEval.ts` does for IAM policies and EventBridge patterns, and should not compare against one expected document.

The scoreboard names a question column after its first `id="..."` or first backticked word. A question that has neither natural name opens with a short backticked label, as in `` `reports-read`: Write an IAM identity policy... ``. The label is sent to the model, so it must not give the answer away.

Any grader that runs model code uses the Docker sandbox, and `pnpm tsx scripts/composite/sandbox-check.ts` must report that it held. An empty answer counts as wrong. A question the provider never answered is left out of the score.

One model on two OpenRouter hosts can differ in quantization and in how much it thinks by default. Unpinned routing mixes them within a run, and the scoreboard hides such runs unless `?mixed=1` is in the URL. Each scoreboard row is one model + host + thinking setting. The quantization is what the host stated on the day of the run, and each quantization usually comes with a different host, so a gap between two quantizations can also be a gap between two hosts.
