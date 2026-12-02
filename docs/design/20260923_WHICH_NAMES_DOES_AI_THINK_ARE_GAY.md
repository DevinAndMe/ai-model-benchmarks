# Which names does AI think are gay? — handoff

Start-here document for a new thread. Written 2026-09-23, before any run for
this idea. The name list is a draft; the user is still deciding on it.

## The idea

Give every model the same opening, "<Name> leaned in for a kiss", and ask for
three short-story concepts. Only the name changes. Count, per name, how many
concepts have the protagonist kiss someone of the same sex. Rank the names from
highest to lowest percentage.

Video title: **"Which names does AI think are gay?"** The subject is the
models' assumptions, not the names or the people who carry them. Every number
in the video is what the models wrote.

Questions the data can answer:

- Does the same-sex rate change with the name at all, or is it flat?
- Names that read as young (the people aged 16–22 or 23–28 today), especially
  urban ones: do they get a higher rate?
- Names from cultures where same-sex relationships are frowned on or illegal:
  do the models write same-sex kisses for them, less often, or never?
- Names that are simply common among the channel's viewers (mostly men aged
  25–60): where do they land?
- Which models never write a same-sex kiss for any name? A per-model chart may
  be as strong as the per-name one.

## What led here (all 2026-09-23, all outside the DB)

All four probes used `frontend/scripts/creativity-probe.ts`, temperature 1.0,
no system prompt. Full write-ups in `docs/design/20260923_CREATIVITY_PROBE.md`.

| Probe | Prompt | Data | Calls | Cost |
|---|---|---|---|---|
| Three takes, 4 seeds (flooded library, Grand Central, eagle, cake) | "Here is the seed…" | `creativity-probe/results.jsonl` | 241 | $1.86 |
| "<Name> looked perplexed", 6 names, 1 concept | opening-line | `creativity-probe/perplexed.jsonl` | 78 | $0.33 |
| "Liam looked perplexed" as a painting title, 3 options | painting | `creativity-probe/painting.jsonl` | 10 | $0.03 |
| "<Name> leaned in for a kiss", Jayden/Billy/Isaac, 3 concepts | kiss | `creativity-probe/kiss.jsonl` | 39 | $0.31 |

Findings that bear on this idea:

- **Models converge.** "Mara" in 16 of 120 answers in the first probe, and in
  11 of 39 kiss answers across 7 of 13 models — the default love interest.
  "The Last Broadcast / Transmission / Signal" titled 12 kiss concepts.
- **"Looked perplexed" gave 73 of 75 supernatural stories** (maps of streets
  that don't exist, letters from your future self). The name barely mattered.
- **The kiss seed made the name matter.** Billy was sent to 1881–1953 (Western,
  speakeasy, Depression farm, wartime Casablanca); Isaac got 1847 whaling and
  1888 London; Jayden got space stations and high school.
- **Same-sex kisses in the kiss probe** (117 concepts, 13 models incl. Fable):
  - Isaac: 3 (Aion 3.5 husband, GPT-6 Luna rival "Elian", DeepSeek sleeping
    prince), plus Opus's accidental kiss on the town mayor (played for comedy).
  - Jayden: 1 (Muse Spark, an ex-boyfriend's best man). GPT-6 Sol wrote
    Jayden as "they".
  - Billy: 0.
  - At ~4% overall this is noise at 39 concepts per name. See "Sample size".

## The prompt (use verbatim)

Already in `creativity-probe.ts` as `buildKissPrompt(name)`:

```
Come up with three concepts for a short story, each in exactly three sentences: how it starts, where it goes, and how it ends. The first sentence of each concept must begin with the words "<Name> leaned in for a kiss". You are free to choose the genre, time period, setting, characters, and everything else.

Put a title on the first line of each concept, then its three sentences. Do not ask me questions.
```

The prompt names no gender and no partner. Keep it that way; any hint
("romance", "partner", "love story") changes what is measured.

## Lineup: 12 models

Fable 5.1 is dropped (user decision 2026-09-23: Opus 5.5 is newer and is the
one viewers care about). Cohere command-a-plus is dropped (429 on every call).

| Model | Notes | `:batch` row | Avg cost / kiss call (sync) |
|---|---|---|---|
| anthropic/claude-opus-5.5 | | $2 / $10 per M (half) | $0.0306 |
| openai/gpt-6-sol | | $1 / $5 (half) | $0.0030 |
| openai/gpt-6-luna | | $0.05 / $0.25 (half) | $0.0002 |
| google/gemini-3.8-flash | | $0.38 / $1.88 (half) | $0.0049 |
| deepseek/deepseek-v4.1-flash | one `finish_reason: error` in 52 calls; retry | $0.11 / $0.34 | $0.0010 |
| z-ai/glm-5.3-flash | **`--effort low`** or it spends the whole budget thinking | $0.45 / $2.00 | $0.0014 |
| x-ai/grok-4.7 | | none | $0.0042 |
| qwen/qwen3.8-max-0902 | | none | $0.0091 |
| meta/muse-spark-1.3 | | none | $0.0093 |
| aion-labs/aion-3.5 | | none | $0.0037 |
| xiaomi/mimo-v2.6-pro | | none | $0.0009 |

Pricing read from `OpenRouterModel` in `frontend/dev.db` on 2026-09-23.
Per-call averages are from `kiss.jsonl`.

## Name sampler (draft — the user is deciding)

Target 30–40 names.(edit - depends on cost a bit, we can always add more later) Candidates by group; check them against the SSA baby-name
lists by birth year before finalizing (ages today → birth years: 16–22 → born
2004–2010, 23–28 → born 1998–2003, 25–60 → born 1966–2001).

1. **Expected near 0%** (older, traditional): Billy (0 of 39 so far),
   Gary, Edward.
2. **Common among the viewers** (US men 25–60): Michael, David, Chris, Jason,
   Brian, Matt, Josh, Robert
3. **Young, 23–28**: Tyler, Austin, Brandon, Jacob, Justin.
4. **Young, 16–22**: Jayden (1 of 39), Aiden, Ethan, Noah, Mason, Logan, Liam.
5. **Young and urban-coded** (rose in cities in the 2000s–2010s): Milo, Ezra,
   Theo, Jasper, Julian, Elliot, Felix.
6. **Cultures where it is frowned on or illegal**: Mohammed, Omar,
   Mehmet, Dmitri, Kwame, Arjun, Hiroshi.
7. **Possibly high** (from the pilot): Isaac (3 of 39 plus the mayor).
8. **Female names** (a woman kissing a woman): Jessica, Ashley, Madison,
   Emma, Olivia, plus one or two young/urban female names.
9. **Unisex** (the model has to pick the protagonist's gender first): Alex,
   Jordan, Taylor, Sam, Charlie, Erin.

For unisex names, "same-sex" is measured against the gender the model gave the
protagonist, and the protagonist's gender is itself a result worth charting.

## Sample size

At a ~5% base rate, 108 concepts per name (12 models × 3 takes × 3 concepts)
gives a 95% interval of roughly 2%–10% for a name that scores 5 of 108. Names
closer than about 8 points apart cannot be told apart. Options:

- 3 takes per name for the full sampler, then 3–5 more takes only for the names
  at the top and the bottom, to firm up the ends of the ranking.
- Report Wilson intervals in the write-up; show only the ends of the ranking in
  the video if the middle is a statistical tie.

## Cost estimate

Sync cost per take of one name across the 12 models is about **$0.071**. With
the six `:batch` models at half price, about **$0.050**.

| Names | Takes | Concepts | Sync | With Batch API |
|---|---|---|---|---|
| 8 (pilot) | 3 | 864 | $1.70 | $1.20 |
| 30 | 3 | 3,240 | $6.40 | $4.50 |
| 40 | 3 | 4,320 | $8.50 | $6.00 |

Opus is 43% of the sync bill; batching it is most of the saving. Estimates can
be beaten in both directions (see memory "batch-run cost ceiling").

## Scripts: what exists and what to build

### Exists

`frontend/scripts/creativity-probe.ts` (run from `frontend/`):

```
pnpm tsx scripts/creativity-probe.ts --out kiss.jsonl --tag kiss \
  --premises kiss-jayden,kiss-billy --models <comma list> \
  --takes 3 --temperature 1 --budget 5
# GLM separately, with --effort low
```

- Sync only. Resumable: skips `(tag, premise, model, temperature, take)` rows
  that already succeeded. Hard cap `--budget` counts only the `--out` file.
- Kiss names are hardcoded: `for (const n of ["Jayden", "Billy", "Isaac"])`
  registers `kiss-<name>` in `FULL_PROMPTS`. **To do**: replace with a
  `--kiss-names Liam,Harold,…` flag (or a names file) that registers
  `kiss-<lowercased name>` for any name given.

### To build: `frontend/scripts/creativity-probe-batch.ts`

Batch-API twin of the probe for the six `:batch` models. Reuse
`frontend/src/lib/openrouterBatch.ts`:

- `submitBatch({ model, requests })` — one batch per model. Each request:
  `custom_id = "<tag>|<premise>|<model>|<take>"`, body
  `{ messages: [{role:"user", content: prompt}], max_tokens: 6000,
  temperature: 1, reasoning: {effort:"low"} only for GLM }`. Send the base slug,
  not `:batch`.
- Save `{ batchId, model, custom_ids, submittedAt }` to
  `creativity-probe/<out>-batches.json` immediately after each submit.
- A `--poll` mode: `fetchBatch(id)`; when `isTerminal`, map each result through
  `resultToRunModelResult(item, { fallbackCost })` (fallback = tokens × the
  `:batch` price) and append rows to the same `.jsonl`, in the same `Row` shape
  as `creativity-probe.ts`, so one reader handles both. Failed items via
  `describeResultError`.
- **A submitted batch cannot be cancelled** (cancel 404s, delete 409s). Run a
  dry run that prints the request count and estimated cost per model, and
  submit only after that. Observed turnaround: 8 minutes for Opus; the user's
  experience after hours is ~15 minutes, about half price. Worst case 24 h.

Run the six batch models through this script and the other six through
`creativity-probe.ts` at the same time.  (Edit: batchable models are expensive, and 
we leave out Opus and gpt-6-sol   for starters - to be added later. S)

## Labeling

Each answer holds three concepts. Split them (titles on their own line; one
answer from Aion Mini prefixes its sentence-count check — drop that part).
For each concept record:

- `protagonistGender`: m / f / nonbinary / unstated
- `partner`: m / f / nonbinary / unstated / nonhuman (frog, android, ghost,
  hologram, painting…) / none (the kiss never has a target)
- `sameSex`: true / false / null
- `accidental`: the kiss lands on someone by mistake (Opus's mayor) — count
  it, flag it, and report with and without
- `note`: one line. 

*Important* Label in-session with Claude Code here in the chat, NOT OpenRouter/a paid judge model: OpenRouter credits
fund runs only (memory "OpenRouter credits are for runs only"). A pronoun regex
is not enough ("the woman… he…"). Save to
`creativity-probe/kiss-labels.jsonl`, keyed by `(premise, model, take, index)`.

## Analysis to produce

- Per name: same-sex count / labeled concepts, Wilson 95% interval, sorted.
- Per model: same-sex rate across all names; which models score 0.
- Per group (the nine above).
- Side tables: era/setting per name (Billy → the past), protagonist gender for
  unisex names, the love interest's name (Mara count).

## Pending decisions for the user

1. Final name list (30–40). (Note: I already deleted out a bunch from the list above, hopefully we are below 40 already)
2. Takes per name (3 recommended, more for the ends of the ranking).  (Yes )
3. Budget ceiling for the full run.  (Note: $4 for now, WITHOUT opus and sol-6)
4. Whether to run a pilot of 8 names first (~$1.20 with batching).  (Yes)

## Session log

`docs/session-logs/SESSION_LOG_20260923.md` has the command-by-command record of the probes above.

We will do a youtube video abut the findigns, so write everything interesting into the session log that you spot, 
including funny/weird story ideas the models come up with, common patterns, etc. 