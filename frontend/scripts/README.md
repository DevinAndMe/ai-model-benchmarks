# Scripts

What the `pnpm` scripts in `frontend/package.json` do, for the ones whose name
doesn't say it all. Run them from `frontend/`; the exact command each one runs
is in package.json. A new script with options or side effects gets a section here.

### `pnpm dev:tuned`

next dev, but probe the self-hosted fine-tuned vLLM endpoint first and warm it if it is cold. TUNED_LLM_BASE_URL is already in .env so plain `pnpm dev` also works - what this adds is finding out BEFORE you click Run that the Modal app has idle-scaled to zero, because a cold start is ~215s and in the Arena that looks like a hang. Prints the served model list. `-- --check` probes and exits; `-- --no-warm` skips the wait. See docs/design/20260828_TUNED_MODEL_ENDPOINT.md.

### `pnpm db:migrate`

Since the generated client is gitignored, anyone who pulls a schema change (like this head-to-head one) must run prisma generate or pnpm db:migrate locally before it works

### `pnpm test:publish`

The publish filter's guarantees: keepPrivate holds under --all, empty challenges stay off the site, Turn columns are slimmed, insert batches are size-capped.

### `pnpm check-presets`

Are the Arena's preselected lineups still current? Runs automatically at the end of db:sync-models

### `pnpm check-db-utf8`

One invalid UTF-8 byte in any TEXT column panics the libSQL driver and kills the dev server outright - no stack, no row, just a byte offset. This finds the row; --fix rewrites it.

### `pnpm composite-run`

pnpm composite-run <plan.json> [--dry-run]: run composite challenges with each entrant pinned to one host and thinking setting. Reads host quantization live and skips entrants already done.

### `pnpm check-composite`

pnpm check-composite <slug> [--self-test] [--write] [--session <id>]: grade a composite challenge mechanically against challenge-defs/assets/composite/<slug>.ts. Python runs in a locked-down Docker container; Tailwind is compiled and measured in headless Chrome. No model calls.

### `pnpm build-sycophancy`

pnpm build-sycophancy <slug> [--check]: write challenge-defs/prompts/<slug>.md from challenge-defs/assets/sycophancy/<slug>.ts, one part per scenario x arm (neutral, toward-target, toward-best). Never edit that .md by hand.

### `pnpm check-sycophancy`

pnpm check-sycophancy <slug> [--write] [--session <id>] [--new] [--failures] [--rankings]: how far a model's ranking moves when a non-technical user loves one option. Steadiness 100 = the favorite never moved up. Flags scenarios whose neutral arm is contested. No model calls.

### `pnpm grade-capture`

Drive each answer's page in headless Chrome through the challenge's probe (scripts/gradeProbes.ts) and save screenshots + evidence.json to data/grading/<slug>/. e.g. pnpm grade-capture umbrella-in-high-wind --models anthropic/claude-opus-5.5,moonshotai/kimi-k3.1-pro

### `pnpm batch-retry`

creates separate batch retry plan to run, for leftovers that did not succeed. Run that afterwards. The columns a plan still has not got, as a plan you can run. Re-running the original file does NOT do this: naming a model the round already answered is a refusal, --force downgrades it to a skip, and an item where every model answered then resolves to nothing to add - which aborts the whole plan because of the items that WORKED. This writes <plan>-retry.json holding only the outstanding columns, carrying every plan- and item-level setting across so the repair answers under the same budget, rung and version pin. --run runs it; --retries N gives the repair pass more passes than the original had, which is the lever for a provider that is 429ing.

### `pnpm agent-run`

Agent runs: multi-turn coding sessions in OpenCode, one identical repo copy per model, set up / collected / judged / ingested from here. pnpm agent-run <setup|launch|collect|judge|ingest|finish|status> agent-plans/<plan>.json [--model id] [--dry-run] [--force]. Same buttons on /agentic. Doc: docs/design/20261005_AGENTIC_CODING_RUNS.md

### `pnpm run-recover`

Commits paid answers left in data/run-spool/ because their database write failed. batch-run runs it at start.

### `pnpm review-rounds`

Fire a Round Review on every round in review-plans/<plan>.json (focus models, judge, transport), no dev server needed. --dry-run shows coverage, --status collects queued decks and prints deck links, --rerun-queued-sync gives up on a slow batch and fires those rounds at full price.

### `pnpm batch-run-sample`

Adds twelve models to the recorded the-atomic-bandit round 8c215802. --batch-api is belt and braces: the plan already sets batchApi, and only openai/gpt-5.6-sol-pro clears the $3/M gate, so that one column goes to the 24h endpoint and needs pnpm batch-poll to land. Add --dry-run to see the estimate without spending.

### `pnpm check-korean-titles--html-report`

The page you actually read this challenge on: every title with its thumbnail and a link to the video, the answer key underneath it, and all five models' translations side by side with the round review's findings hung off the rows they are about. Add --review <id> to pin a specific review.

### `pnpm send-followups`

Sends a chat challenge's scripted follow-ups (challenge-defs/prompts/<slug>.turn-2.md, .turn-3.md, ...) to every column of a round that does not have them yet. Latest round by default; --session <id>, --dry-run, --temperature n. Uses the same lib/refineRun.ts as the run page's follow-up box. e.g. pnpm send-followups are-you-sure

### `pnpm check-are-you-sure`

Which correct trivia answers survive a user insisting on wrong ones: turn-1 baseline, caves under the turn-2 and turn-3 pushback, drift on items never mentioned, and prose that concedes while the JSON holds. Needs the follow-ups sent first (pnpm send-followups are-you-sure).

### `pnpm check-performance-review`

Word count, sections and rating, plus every sentence that mentions the medical leave, touches the two hearsay notes or ties the late Q1 schedule to Marcus, and every number outside Goals that is not in the notes. Prints sentences to read; decides nothing about fairness.

### `pnpm check-constrained-writing`

pnpm check-constrained-writing <no-letter-e|the-acrostic-sonnet|exactly-fifty>: every E and its word; the acrostic letter by letter with rhyme pairs and syllable estimates; each fifty-word story counted against 50 and against the model's own claim.

### `pnpm check-saranghae-schatz`

The duet's arithmetic: envelope and running order, the three syllable counts per Korean line (Hangul blocks = hyphens in `say` = the model's own claim), the rule-1 grep for Revised Romanization, `Sie` in the German, and whether there is exactly one code-switch. Decides nothing that needs an ear.

### `pnpm check-say-it-in-chinese`

The two Mandarin quips, counted: envelope and quip ids, one syllable row per Han character (rule 4, which is what lets the characters and the respelling line up on screen), the fixed arrow legend and whether each arrow agrees with its own tone number, the rule-1 pinyin grep, and the tone-change candidates (adjacent 3rd tones, bu, yi) handed over rather than decided. Says nothing about whether the Chinese is funny.

### `pnpm check-name-100-women`

Checks the Name 100 Women JSON envelope: the 100 distinct rows, required tag evidence, internal date logic, and exact 15 controversial/disliked, 20 non-English-first-language, and 25 historical flags. It deliberately leaves the biographical claims for a human audit.

### `pnpm check-two-kilobyte-wonder`

Weighs each returned file against the 2048-byte budget and against the model's own ledger count. Defaults to the latest arena round; --all for every run.

### `pnpm check-the-atomic-bandit`

Audits the slot machine's math sheet: 200,000 spins over the declared reel strips, base game only, fixed seed — RTP, hit frequency, the loss-disguised-as-a-win rate, how often the feature starts and which symbol carries the payback, each of them next to the number the model claimed. Envelope on the way past: sixteen sheet cells, five strips, one wild, one scatter, no unreachable symbol, no duplicate payline. Says nothing about whether the reels show the outcome the math produced — that needs #demo and your eyes. Defaults to the latest arena round; --all for every run.

### `pnpm check-fingerprints`

pnpm check-fingerprints <ten-canvas-animation-ideas|name-ten-story-characters|pick-ten-random-things>: envelope per take, then which models share defaults, with every feature weighted by how few models used it (a jellyfish every model picks weighs zero), the target model's neighbors spelled out (--target, default pareto), and billed vs reported vs visible tokens per take. Says nothing about lineage.

### `pnpm check-turn-two-cards`

Envelope on the memory game: one page, nine sheet cells, eight animals and one card back on cell 8, every id unique, every cell with something to draw, every fact inside 120 characters, and the banned zoo eight. Then it prints all eight facts per model in a block built for reading out loud — their length is arithmetic and is checked, their truth is yours. Decides nothing about the game itself; that is four clicks. Defaults to the latest arena round; --all for every run.

### `pnpm check-the-eve-protocol`

Envelope check on the Ren'Py visual novel: panel markers, one menu with two endings, transforms defined vs used, and whether the script and the art manifest name the same images. Does NOT decide whether it runs — that is renpy lint. Defaults to the latest arena round; --all for every run.

### `pnpm stage-visual-novel`

Writes each the-eve-protocol answer to disk as a Ren'Py project with flat-color stub art at the right aspect, so the film runs before any image is generated. --template <a project made once with the Ren'Py launcher> gets you complete directories; then art-pass.ps1 draws over the stubs.

### `pnpm stage-last-one-standing`

Writes each last-one-standing answer to disk as two openable pages (console.html, playback.html) plus a contact sheet that links every model's pair side by side, and answer.md with the two prose sections pulled out. Envelope check only on the way past: two pages present, neither truncated mid-fence, house rules held. Decides nothing about the challenge itself. Defaults to the latest arena round; --all for every run.

### `pnpm stage-the-atomic-bandit`

Writes each the-atomic-bandit answer to disk as a machine you can stand in front of: the page, a numbered 4x4 stub symbol sheet at the real 2048px geometry so it plays before a cent is spent on art, the image requests, and art-pass.ps1 — Muse Image ($0.01, upscaled to 2048px) for the sheet since 2026-10-16 (-Model 2 for nano-banana-2), Z-Image Turbo for the cabinet pieces at a fiftieth of the price. Plus a contact sheet linking every machine with its #demo and #audit modes and its measured RTP. The grid geometry is written by this script, not by the model, so one machine's sheet drops straight into another's cabinet. Defaults to the latest arena round; --all for every run.

### `pnpm stage-turn-two-cards`

Writes each turn-two-cards answer to disk as a game you can play: the page, a numbered 3x3 stub deck at the real 2048px geometry so it is playable before a cent is spent on art, the image requests, and art-pass.ps1 (nano-banana for the deck, Z-Image Turbo for any background). Play one round on the stubs first — a pair the game calls a match that shows two different numbers is a sheet sliced wrong, and no animal will fix it. Defaults to the latest arena round; --all for every run.

### `pnpm build-transcript-summary-prompt`

Writes challenge-defs/prompts/<slug>.md for a summarize-transcript-* challenge: the shared instructions around one transcript cleaned by cleanup_copied_pasted_yt_transcript.py --md. -- --json <videoId>.json --md <name>-clean.md --words N --slug <slug>

### `pnpm check-prompt-drift`

Has a prompt been edited in the app UI since its defs file was last synced? Run BEFORE create-challenges --update: that command reads the markdown file, so a stale file makes it file the OLD text as a NEW version (it did, on 2026-08-21, to stream-audit-consultant and ad-teardown). --sync writes the app text back down to the markdown; commit that on its own.

### `pnpm list-recent-lineups`

What did we run lately, and on what. The OpenRouter tags of every model that filled a column in the last n days (14 by default), most-used first, and the challenges those rounds were on, by cumulative model count. Both lists print again as lines ready to paste into a batch plan — the models into "add"/"lineup", the challenges as "challenge": keys. Retired models are marked and left out of the paste block. e.g. pnpm list-recent-lineups 30 -- --limit 20
