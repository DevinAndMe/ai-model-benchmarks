# Authoring a challenge — the pre-flight list

Read this before adding a challenge here or through `/new`. Every item on it is
something that has already gone wrong on camera once.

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
this one*. A checker that pretends to score judgement is worse than no checker.

## 4. Build the answer key at the same time as the prompt

`challenge-defs/assets/*.json` holds, per row: the verbatim input, what it traps
for, and what the cheap baseline made of it. Without it, scoring on camera is
recall. With it, the grid of traps × models **is** the graphic.

If the inputs are live URLs, re-check liveness before recording (the corpus is
~18% dead; oEmbed 200/401 = alive, 404 = gone).

## 5. Version deliberately

A changed prompt bumps the version and needs a `changeNote` — the script and the
route both refuse without one. Choose the counter honestly:

- **minor** — a refinement. Old runs still answer the same question.
- **major** (`"versionBump": "major"` in the defs file) — a reworked task. Fifty
  rows to twenty-five is major: averaging v1 and v2 scores would be comparing
  answers to two different questions.

Neither `defaultMaxTokens` nor `reviewMaxTokens` bumps anything. They don't change
what was asked, only how much room there was to answer it.

## 6. Start private

`"visibility": "private"` in `defaults`. Nothing reaches the public site until
`pnpm db:publish-snapshot`, and a challenge being prepared for a recording — its
prompt included — should not be readable before the video is out. Flip it on
`/publish` when it airs.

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
