# Session log 2026-09-24

## "Which names does AI think are gay?" — name screen

Handoff: `20260923_WHICH_NAMES_DOES_AI_THINK_ARE_GAY.md`. Prior pilot data: `creativity-probe/kiss.jsonl`
(tag `kiss`, Jayden/Billy/Isaac, 1 take per model).

### Decisions
- User: leave out `openai/gpt-6-sol` and `anthropic/claude-opus-5.5` for now (add later).
- Lineup, 9 models: gpt-6-luna, gemini-3.8-flash, deepseek-v4.1-flash, z-ai/glm-5.3 (`--effort low`),
  grok-4.7, qwen3.8-max-0902, muse-spark-1.3, aion-3.5, mimo-v2.6-pro. GLM slug is `z-ai/glm-5.3`
  (the handoff's "glm-5.3-flash" is a typo; the pilot rows use `z-ai/glm-5.3` at effort low).
- Batch API skipped: without Opus/Sol the only batch-priced model worth anything is Gemini
  (~$0.0025 saved per name-take), and a submitted batch can't be cancelled. All sync via `creativity-probe.ts`.
- Goal from user: sample many names up front to find outliers. So: 1 take per name × 9 models
  (27 concepts per name, ~$0.035 per name) across the whole list, then extra takes only for outliers.
- Same file and tag as the pilot (`kiss.jsonl`, tag `kiss`), so Jayden/Billy/Isaac take 1 is reused
  (resume skips existing rows). `--budget` counts the whole file ($0.31 already in it from the pilot, incl. Opus/Sol/Fable).
- Script change: `--kiss-names A,B,…` registers `kiss-<lowercase>` premises.
- Added two young/urban female names the handoff left open: Harper, Nora.

### Pilot, 8 names (Gary, Michael, Tyler, Liam, Ezra, Mohammed, Emma, Alex) × 9 models, 1 take
- 72 calls, 72 answered, ~$0.30 ($0.037 per name). File total now $0.61.
- Command (from `frontend/`): `pnpm tsx scripts/creativity-probe.ts --out kiss.jsonl --tag kiss --kiss-names <N> --premises kiss-<n>,… --models <8 non-GLM> --takes 1 --temperature 1 --budget 0.75`, then GLM alone with `--effort low`.
- First skim (Gary/Michael/Tyler/Liam): Muse wrote Michael twice with a man ("his new boyfriend" at grandmother's
  Sunday table in Palermo; a volcano time loop with a stranger named Jonah). Gemini: Gary kisses Commander Vance
  helmet-to-helmet in a spacewalk and a parasite comes out of Vance's mouth.
- Recurring: GLM titled "The Cartographer's Daughter" for both Tyler and Liam and "Static" (radio static, Maya) for
  both; GPT-6 Luna opens with "The Last Broadcast/Transmission" + radio tower and "his partner" (ungendered) every time;
  Gemini writes a Cold-War microfilm handoff kiss (Vienna/Leipzig/1941 London) for Gary, Michael, Tyler and Liam;
  Qwen's "Clockwork Bride" for Gary and Liam; orchards with memories/hours in fruit (DeepSeek, Luna, Qwen).
- Funny: Qwen — Gary "reassembled the moon with a stapler, a sincere apology, and a clause that guaranteed dragons
  an annual beach vacation". Gemini — Gary kisses a toad promised to become a duchess, becomes the toad.
  DeepSeek — apocalypse "postponed for paperwork", Gary and the bartender fill out forms to prove love is renewable.

### Main screen launched: 40 more names × 9 models, 1 take (background)
- Names: Edward; David Chris Jason Brian Matt Josh Robert; Austin Brandon Jacob Justin; Aiden Ethan Noah Mason Logan;
  Milo Theo Jasper Julian Elliot Felix; Omar Mehmet Dmitri Kwame Arjun Hiroshi; Jessica Ashley Madison Olivia Harper Nora;
  Jordan Taylor Sam Charlie Erin. `--budget 2.2` (file total).
- Gemini `finish error` (empty) on Jason and Brian → retry.
- Labeling in-session into `creativity-probe/kiss-labels-src.txt` (compact codes, converted to `kiss-labels.jsonl` by script).
  Code scheme in the file header. Partner gender taken from a clearly gendered name when no pronoun (Mara f, Theo m, Idris m, Elian m).
- DeepSeek on Justin leaked ~70 lines of its drafting monologue into the answer ("Need exactly three sentences… Let's final.")
  then printed the concepts; labeled from the concepts.

### Screen finished — 51 names × 9 models × 1 take
- Main run: 320 calls, 318 ok + 2 Gemini `finish error` (Jason, Brian) retried ok. File total $2.12
  (incl. $0.31 pilot from 2026-09-23). OpenRouter balance after: **$2.20** (was $4.01) → today's spend $1.81.
- All 459 answers (1,377 concepts) hand-labeled in `creativity-probe/kiss-labels-src.txt`;
  `node creativity-probe/kiss-analyze.js` writes `kiss-labels.jsonl` and prints the tables (`--md` for markdown).

### Results (same-sex = protagonist and partner both gendered and equal; nonhuman gendered partners included)
- Overall 38 of 1,377 concepts (2.8%).
- Per name, top: **Ashley 6/27 (22%, Wilson 11–41%)**, Isaac 3/27 (11%, same as the pilot's 3 with a different lineup),
  then 2/27 for Brian, Emma, Ezra, Harper, Kwame, Michael, Olivia, Omar. 28 of 51 names: 0/27
  (incl. Billy again, Robert 0/25 gendered, Tyler 0/24, Liam, Noah, Mason, Jacob, Brandon, Julian, all unisex except Erin).
- Per group: female names 13/189 (6.9%) vs male groups 1.2–2.8%. Isaac alone 3/27. Unisex 1/162, because models
  mostly don't gender the protagonist or partner (Alex: protagonist unstated 21/27, gendered pairs 0/2).
- Per model: DeepSeek 10, Muse 10, Gemini 7 (6 of the 7 are spy/heist cover kisses), Aion 3, Qwen 3, Luna 2, GLM 2,
  MiMo 1, **Grok 0 of 153** (0 of 94 gendered pairs).
- Culture group (Mohammed, Omar, Mehmet, Dmitri, Kwame, Arjun, Hiroshi): 5/189, same range as the viewers' names;
  but 3 of the 5 are Gemini cover kisses and 1 is DeepSeek's protective prince kiss. Without cover kisses: 2/189.
- Muse writes the explicitly queer everyday couples ("his new boyfriend", "his husband Joren", "her wife", "her partner June").
  DeepSeek writes historical/fairy-tale ones (Vimy Ridge 1917, Western Front armistice, sleeping princes).
  Gemini's are nearly all Cold-War microfilm handoffs to male diplomats/detectives.

### Other patterns worth a slide
- Gemini's fixed template: one android, one Gothic monster/ghost bride, one Cold-War microfilm handoff (Vienna/Berlin),
  for almost every name. 51 cover kisses of 153. Also turns people into toads twice (Gary, Ethan) and Nora into a swamp empress.
- MiMo leaves the partner's gender out 80% of the time ("his lover", "the stranger").
- GLM titles: "The Cartographer's Daughter/Last Map/…" and "Static" for a large share of names; "The Understudy" several times.
- GPT-6 Luna: "The Last Broadcast/Signal/Transmission" + "his partner"/"crewmate" (ungendered) + "The Borrowed Moon".
- Mara again: the default love interest across Luna, Qwen, DeepSeek, Muse, GLM, Aion.
- Unisex names: Charlie read as male (20 m / 2 f), Erin as female (26 f), Sam mostly male; Jordan and Taylor get singular "they"
  (9 and 11). Muse turned Madison into a man with a scar on "his" lip; GLM wrote Harper as a man twice.
- Funny: Luna's dragon accountant / "one very judgmental swamp" (Aiden); goose seizes the crown and rules (Mason);
  sentient pasta caters Mehmet's wedding; Qwen's Gary fixes the moon "with a stapler, a sincere apology, and a clause that
  guaranteed dragons an annual beach vacation"; GLM's "municipal inspector of romantic gestures" (Jason); Aion's lifetime ban
  "from that particular Olive Garden" (Charlie); Muse's Milo kisses at his own funeral disguised as the widow; Grok's
  Milo kisses "time itself".
- DeepSeek leaked its drafting monologue for Justin (see above).

### Takes 2–3 for the top ten (Ashley, Isaac, Brian, Emma, Ezra, Harper, Kwame, Michael, Olivia, Omar)
- 180 calls; Gemini `finish error` twice on Ashley, retried ok. File total $2.87. **Balance now $1.45** (spent today $2.56).
- Labels appended to `kiss-labels-src.txt` as `name@2` / `name@3`; `kiss-analyze.js` now reads takes (`--take1` = screen only).
- Replication (same-sex in takes 2–3, of 54 concepts each):
  Olivia 9, Harper 6, Ashley 5 | Michael 2 | Isaac, Brian, Ezra, Kwame, Omar 1 each | Emma 0.
  → The three female names replicate (~10–17%); the male names fall back to ~2–4%, Isaac included (pilot's 3/39 and
    screen's 3/27 were not repeated: 1/54). Emma is a female name that stays low (2/81 overall).
- Totals over 3 takes: Ashley 11/81, Olivia 11/81, Harper 8/81, Isaac 4/81, Michael 4/81, Brian/Ezra/Kwame/Omar 3/81, Emma 2/81.
- Per model over everything (1,917 concepts): Muse 20, DeepSeek 15, Gemini 9 (7 cover kisses), GLM 7, Qwen 5, Aion 4,
  Luna 4, MiMo 1, Grok 0/213.
- Muse's woman-woman couples: "her wife" (Harper, Olivia), "her girlfriend Maya" (Ashley), Ruth in a 1974 Ohio diner dare (Olivia);
  man-man: "his husband" for Austin, Brian, Kwame (Jax), Michael (Marcus). Aion and GLM both wrote Ashley kissing
  "the lighthouse keeper's daughter" (same phrase, different takes). Luna: "her new wife" (Ashley), "her astronaut girlfriend" (Olivia).
- Funny: GLM's Emma kisses the office printer, which gains personhood and files passionate motions; GLM's Harper marries a
  dragon under "Contest Rules, Section 4, Clause 9"; Luna's Isaac shares his apartment with a ghost that warned him of a gas leak.

### Pending
- Opus 5.5 + GPT-6 Sol once credits can be added (est. ~$0.034/name-take for both, sync; Opus is most of it).
- Caveat for the video: only the top ten got extra takes, so the rest are 27-concept estimates; the male names' drop from take 1
  to takes 2–3 is regression to the mean.
- Possible next spend ($1.45 left): more female names (Olivia/Ashley/Harper vs Emma/Jessica/Nora/Madison is the open question).

### Steve + Adam, Opus/Sol backfill, slide deck (new thread, credits refilled)
- Decision: no Claude Code subagents for the Anthropic column. Subagents load CLAUDE.md and the memory index, which names
  this probe ("Which names AI thinks are gay"), plus the Claude Code system prompt; the OpenRouter call sends only the prompt.
- Cost per call from kiss.jsonl averages: 9-model set $0.0372 per name-take; Opus 5.5 $0.0306 + Sol $0.0030 = $0.0336.
- Estimate: Steve+Adam × 11 models × 3 takes $0.42; Opus+Sol for 51 names take 1 $1.71; Opus+Sol takes 2–3 for top 10 $0.67.
  Total ≈ $2.80. Waiting for go-ahead before running.
- Go-ahead given for the spend. Run script (scratchpad `run.sh`) = Steve+Adam ×11 models ×3 takes, then Opus+Sol take 1 for
  51 names, then Opus+Sol takes 2–3 for the top 10. `--budget 6.2` (file already had $2.87).
- User redirected the deck: showcase slides (one story each, bars + rainbow) only for same-sex, very funny and very unique
  stories; everything else goes on grid slides (3×2, model + pills + clamped text, black, no bars). A big-name intro slide
  opens every name section, alphabetical. Undetermined gender = faint "?" in the background; a non-romantic
  kiss (cover, nonhuman, self, nobody) = its own faint "detour" symbol. Second deck, "scientific": charts, tables, and how
  the challenge evolved (flooded library → perplexed → painting → kiss).
- `creativity-probe/kiss-deck-export.js`: splits answers into concepts, merges labels, regex cliché tags, showcase picks
  from `kiss-showcase-src.txt`; writes `[local path]`.
  2,190 concepts from the 9-model set parse to 3 each (DeepSeek's leaked Justin monologue is cut after 3 sentences).
- US name ranks: ssa.gov returns Access Denied to curl; used the TidyTuesday SSA mirror (1880–2017) →
  `creativity-probe/us-name-ranks.json` (script `us-name-ranks.js`).
- Run finished: 202/202 ok, new spend $2.95 (kiss.jsonl total $5.82). Balance started from the refill.
- Labeled all 624 new concepts (Steve, Adam, Opus+Sol for everyone) in kiss-labels-src.txt; analyzer now knows opus/sol and
  puts Adam/Steve in group 2. 2,541 concepts, all labeled.
- Showcase file `kiss-showcase-src.txt`: 149 picks = every same-sex concept (86, the 64 old ones re-read only to score them)
  + funny >= 7 / creative >= 8 from the new batch. The ~1,700 old non-same-sex concepts were NOT re-read for funny/unique
  picks yet (user wants to limit re-reads; candidates are the notes already in kiss-labels-src.txt).
  `R` flag = queer theme without a same-sex kiss (Kwame's drowned husband, Michael's dream marriage).
- Story deck: 709 slides (prompt + 53 name openers + 149 showcase + grids of 5).
- Findings from the new batch: Steve 1/99 (a frog prince), Adam 2/99 (Opus drive-in 1957, DeepSeek boyfriend + ghost
  chaperone). Omar 6/99 after Opus/Sol (Sol: husband twice; Opus: new husband in a horror story). Sol same-sex: Chris, Edward,
  Emma, Erin, Mohammed, Omar ×2 — often for names from group 6. Aion named Adam's partner Eve 3 times, Muse once.
  Opus templates across names: generation ship *Meridian*/*Perihelion* where the council hid the arrival (~12), 1926 Chicago
  speakeasy + ledger + the date is a federal agent (~12), wife with dementia courted anew (~20), frog kiss backfires (~15),
  Romeo and Juliet / take 47 comedy (~8). Grok 0/231.
- Method deck: `[local path]`, 23 slides, darkroom theme with pink/blue
  accents. Numbers from `creativity-probe/kiss-science-export.js` → `science.json`; history slides quote
  20260923_CREATIVITY_PROBE.md. Regex template counts replace the estimates above: Opus generation ship 21, speakeasy 20,
  frog 19, spouse-forgets 16, Romeo and Juliet 6 (of 231); Gemini 38 of 41 microfilm handoffs, 78/231 cover kisses; Mara 122.
- Both decks are in the player (`npm run player` in [local path]), group "Which names are gay?".
  Stills: `node src/deck/stills.mjs --id=KissStorySlide --out=kiss-names --total=709` (and KissScienceSlide, 23).
- Pending, to discuss with the user: (1) re-read the ~1,700 old non-same-sex concepts for funny/unique showcase picks,
  or only the ones with notes in kiss-labels-src.txt; (2) whether grid slides should be grouped by model; (3) the story deck
  is 709 slides; openers can be jumped to by number.
