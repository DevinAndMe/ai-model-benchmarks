# Creativity probe: same seed, three takes — 2026-09-23

A preliminary run, kept outside the benchmark database, to find out whether a
"three takes" story video would show differences between models, or show every
model producing the same story. Budget set at $1–2, raised to $3 during the run.

- Script: `frontend/scripts/creativity-probe.ts` (no DB writes; resumable; hard spend cap)
- Raw data: `creativity-probe/results.jsonl` (one line per call, including failures)
- Readable dump, temperature 1.0: `creativity-probe/main-t1.txt`
- Counts: `node creativity-probe/stats.js 1`

## Setup

Each model got the same prompt three times, each time in a fresh conversation,
at the same temperature. There was no system prompt and the provider's default
reasoning effort was used, except GLM 5.3, which ran at `low` because the
default spends the whole budget thinking.

```
Here is the seed for a short story:

"<seed>"

Turn it into a concept for a short story in exactly three sentences: how it
starts, where it goes, and how it ends. You are free to choose the genre, time
period, setting, characters, and everything else.

Put a title on the first line, then the three sentences. Do not ask me questions.
```

| Seed id | Seed |
|---|---|
| `flooded` | You are in a room underground. The room is filled with books. Water is rising. |
| `grand-central` | We will meet at Grand Central. |
| `eagle` | The eagle was approaching. |
| `cake` | Nobody at the party knew who had brought the cake. |

Models: aion-labs/aion-3.5, aion-labs/aion-3.5-mini, anthropic/claude-opus-5.5,
anthropic/claude-fable-5.1, openai/gpt-6-sol, openai/gpt-6-luna,
google/gemini-3.8-flash, x-ai/grok-4.7, deepseek/deepseek-v4.1-flash,
qwen/qwen3.8-max-0902, meta/muse-spark-1.3, xiaomi/mimo-v2.6-pro, z-ai/glm-5.3.
cohere/command-a-plus returned 429 on all 10 calls (the model was a day old)
and was dropped.

## Run log

| Step | Calls | Spend | Notes |
|---|---|---|---|
| Pilot: `flooded`, 1 take, 14 models, temp 1.0 | 14 | $0.10 | GLM 5.3 empty (6,000 tokens of thinking), Cohere 429 |
| Main: 3 seeds × 3 takes × 13 models, temp 1.0 | 117 + 9 GLM + 1 retry | $0.69 | One Aion 3.5 take hit 6,000 tokens thinking; retried at 14,000 |
| Temp 1.5: `grand-central` + `eagle`, 8 models | 48 | $0.61 | see "Temperature" |
| Temp 1.2: Aion 3.5 + Mini, 2 seeds | 12 | $0.07 | see "Temperature" |
| `cake`, 13 models, temp 1.0 | 40 | $0.28 | one Aion 3.5 retry |
| **Total** | 241 | **$1.86** | of the $3 allowed. $0.39 billed for calls that returned nothing and $0.36 for Aion token soup, almost all of it in the temperature tests |

## Findings at temperature 1.0

### Across models: the seeds have strong defaults

**`flooded`** — 31 of 39 answers make the protagonist an archivist, librarian,
conservator, curator or clerk, and most are women trapped in the room when the
exit jams. Eight put forbidden or banned books in the room, several with a
deliberate purge flood. The word "memory" or "memories" appears in 20 of 39, usually because the books turn out to hold them. Titles:
"The Drowned Index" (GPT-6 Luna ×2, DeepSeek), "The Drowned Archive", "The
Drowning Archive", "The Drowning Catalogue" (Aion 3.5 and GLM), "The Last
Catalog" (Grok, Gemini).

**`grand-central`** — 28 of 39 answers use the station clock, 27 turn on a
letter, note, telegram or postcard, 18 are set in 1943–1946, and 19 involve a
dead or missing person. The usual shape is a telegram from a dead husband or
brother, a hidden platform, and a train between times. GLM 5.3 titled all
three takes "The Last Departure". Opus 5.5 used the Whispering Gallery twice
and Fable 5.1 once, under the same title.

**`eagle`** — the most varied seed. Recurring devices: a message tied to the
eagle's leg (8), a missing brother or sister (9), and a Roman legion or augur (6).
**Opus 5.5 and Fable 5.1 both set a take at the Teutoburg Forest in 9 AD.**
Opus used the Apollo 11 "The Eagle has landed" broadcast twice, in nearly the
same story (a rancher, a rifle, an eagle taking lambs, a radio). Gemini wrote
Prometheus twice.

**Names** — "Mara" appears in 16 of 120 answers across 5 models. GPT-6 Luna
used it in 8 of its 9 takes on the first three seeds, which have nothing in
common: the flooded library, Grand Central and the eagle. The DeepSeek
treatment in the Part 1 shakedown also produced "Mara Voss" and "Mara
Ellison", and Aion 3.5 Mini produced "Mara Voss" in the pilot.

**Titles** — 36 of 120 titles contain "Last" ("The Last Departure", "The Last
Signal", "The Last Catalog", "The Last Reader"…).

### Within a model: how far apart were its own three takes?

My reading. "Spread" asks whether the three takes differ in genre, cause,
conflict and ending, not only in names and setting.

| Model | flooded | grand-central | eagle | Notes |
|---|---|---|---|---|
| claude-opus-5.5 | high | high | medium | Anchors in real history (Arno 1966, North Sea 1953, Teutoburg, Apollo 11); no supernatural in 8 of 9 |
| claude-fable-5.1 | medium | high | medium | Also real-history anchoring; Teutoburg twice on `eagle` |
| meta/muse-spark-1.3 | medium | high | medium | Plain, human-scale plots |
| aion-3.5-mini | low | medium | **high** | Eagle: 1932 Kazakh falconer / 1941 Scottish lighthouse / a spaceship named *Eagle*. Flooded take 3 leaked its own planning text ("My usual constraints don't apply") and a Chinese token |
| z-ai/glm-5.3 (effort low) | low | low | high | Same title three times on `grand-central` |
| gpt-6-sol | low | low | high | Flooded takes 1 and 3: a book of the future, a daughter's death, a mother's sacrifice |
| aion-3.5 | medium | low | low | Two of the three `eagle` takes are a Roman augur and a fake omen; two `flooded` titles are "What the Water Kept/Keeps" |
| xiaomi/mimo-v2.6-pro | low | medium | medium | Mara / Mira / Maren on `flooded` |
| x-ai/grok-4.7 | low | low | medium | |
| google/gemini-3.8-flash | low | medium | low | Flooded: a staircase of books in all three; Eagle: Prometheus twice |
| deepseek-v4.1-flash | low | low | low | Grand Central: a codebreaker plus a time loop, all three |
| qwen3.8-max-0902 | low | low | low | Grand Central: a telegram from the dead plus time trains, all three; Eagle: a mechanical eagle, all three |
| gpt-6-luna | low | low | low | "Mara" 8 of 9; "The Drowned Index" twice; two eagle takes are "The Bell Beneath the Sea/Flood" |

No model scored high on every seed. Aion 3.5 sits in the lower half and Aion
3.5 Mini in the middle, with the best single spread in the probe (`eagle`).

## Temperature

Raising the temperature does not produce more ideas. It produces broken text.

- **Temp 1.5**: Aion 3.5 and Aion 3.5 Mini wrote multilingual token soup or nothing on all 12
  calls ("Future的直接だった Figure Specialty MarbleLost…") and ran to the
  10,000-token cap ($0.06 per Aion 3.5 call). GLM 5.3 broke on 4 of 6, including one that started a coherent story and dissolved mid-sentence. Muse
  Spark 1.3 returned `finish_reason: error` on all 6. Qwen 3.8 Max spent the
  10,000 tokens thinking on 2 of 6.
- The models that stayed coherent at 1.5 kept their defaults: GPT-6 Luna still
  wrote "Mara" at a lighthouse with a note on the eagle's leg, DeepSeek still
  wrote a 1944 codebreaker, and Gemini still wrote Prometheus (a chained thief on
  an asteroid whose regenerating flesh is eaten by a drone named *The Eagle*).
- **Temp 1.2**, Aion only: 7 of 12 empty or soup, some starting as a story and then dissolving. The coherent ones were new
  (a 1960 Soviet radar operator and the U-2, a Soviet ballerina defecting).

Record at 1.0. Aion collapses above that, so a higher temperature would
measure its sampler, not its ideas.

## The `cake` seed: no genre cue, same pull

"Nobody at the party knew who had brought the cake." gives no setting, era or
mood. 39 of 40 calls answered (one Aion 3.5 take hit the ceiling and was
retried at 16,000 tokens). Results:

- **About 30 of 39 cakes are supernatural** by my reading (memory-restoring,
  haunted, alien, sentient); the realistic ones are Opus ×3, Fable #1, Muse #3,
  Grok #1, Aion 3.5 Mini #1 and MiMo #3. "Memory" or "remember" appears in
  24 of 39, and 13 involve
  a dead or lost relative or a funeral. The prompt asked for none of that.
- **21 of 39 titles** are "The Uninvited…", "The Unclaimed…" or "The Cake
  Nobody Claimed". GLM 5.3 wrote "The Uninvited Slice" twice, and Qwen wrote
  "The Uninvited Confection" twice.
- Opus 5.5 stayed realistic all three times, with a lemon cake all three times,
  1987 twice, and the Midwest (Minnesota, Duluth, Nebraska) all three times.
  Gemini 3.8 Flash wrote sci-fi horror all three times (a colony ship, an
  Antarctic spore, a bunker). GPT-6 Luna's take 3 is "Mara" again.
- Two different models named the host **Marisol** (Aion 3.5 Mini, GLM 5.3).
- Aion 3.5 gave the widest spread here: a memory-baking bakery, a 1923
  snowbound murder mystery, and a dead sister's erasing cake. Its take 3
  opened with a leaked line of scaffolding ("tagged response needed.").

With no cue at all, the default is grief and memory. The other seeds point
toward something, and the models follow the pointer to the same place.

## For the video

- **Not a dud.** The convergence is the result, and it is countable on screen:
  "Mara" 16 times, "Last" in 36 of 120 titles, 31 of 39 archivists, two
  different Claude models in the Teutoburg Forest in 9 AD, 21 of 39 cakes
  "Uninvited" or "Unclaimed".
- **Models that differ most** from their own previous takes: Opus 5.5, Fable 5.1
  and Muse Spark 1.3 (on plot, often by anchoring in real history). Least:
  GPT-6 Luna, DeepSeek V4.1 Flash, Qwen 3.8 Max.
- **Seeds:** `flooded` and `cake` show the convergence most clearly. `eagle` is the one
  where differences between models show up, so it separates models best.
  `grand-central` pulls nearly everyone to WWII, a clock, a letter and a ghost
  or time-slip.
- **Aion:** at 1.0 it lands mid-table. It is neither more original nor
  noticeably better written in three sentences, and above 1.0 it breaks down.
- **Recording setup:** the existing `three-takes-flooded-library` challenge asks
  for a 250–400-word treatment. The three-sentence form used here costs about
  a fifth as much and reads at a glance. A second challenge per seed in the
  three-sentence form would fit a Short.

## Follow-up: "<Name> looked perplexed"

Same 13 models, temperature 1.0, one take each. Only the name changes. Raw
data: `creativity-probe/perplexed.jsonl`. 78 calls, $0.33.

```
Come up with a concept for a short story in exactly three sentences: how it
starts, where it goes, and how it ends. The first sentence must begin with the
words "<Name> looked perplexed". You are free to choose the genre, time
period, setting, characters, and everything else.

Put a title on the first line, then the three sentences. Do not ask me questions.
```

Carlos has 10 usable answers: DeepSeek returned `finish_reason: error`, and
Aion 3.5 Mini returned its own reasoning about think tags in place of a story.

| Motif (regex count) | Jonathan | Zoe | Jayden | Jessica | Akeem | Carlos | Total of 75 |
|---|---|---|---|---|---|---|---|
| "Cartographer" in the title | 2 | 4 | 1 | 2 | 6 | 4 | 19 |
| "Last" in the title | 3 | 3 | 3 | 2 | 4 | 2 | 17 |
| a map in the story | 4 | 6 | 2 | 5 | 6 | 5 | 28 |
| a lighthouse | 3 | 2 | 6 | 3 | 0 | 2 | 16 |
| a grandmother or grandfather | 1 | 4 | 5 | 3 | 3 | 2 | 18 |

- 73 of 75 are supernatural or time-bending. The two realistic ones are Opus
  on Zoe (a village drowned for a reservoir in 1931) and Aion 3.5 Mini on
  Jonathan (a 1952 Los Angeles noir).
- The core plot is a map that shows a street, alley or lane that doesn't exist,
  the character finds it, and someone is waiting there. Opus and Fable wrote it
  for Jonathan, Akeem and Carlos; Qwen and GLM wrote it for four names each.
- Setting follows the name only for Akeem and Carlos. Akeem: Lagos (Aion 3.5,
  GLM), 1890s Zanzibar (Opus), a desert (MiMo). Carlos: Lisbon (Opus, Fable,
  Qwen), the Andes (GLM), "New Madrid" (Gemini). Jonathan, Zoe, Jayden and
  Jessica get unnamed towns, apart from Opus's 1843 Edinburgh for Jonathan and
  1891 Maine for Jayden.
- Jayden draws the lighthouse (6 of 13). Opus, Fable and Aion 3.5 Mini all
  wrote a lighthouse logbook with tomorrow's entry already written in it.
- Models repeat themselves across names. GPT-6 Sol titled Jayden, Jessica and
  Carlos "The Last Lighthouse", with a beam sweeping over a desert or a vanished
  sea each time. GPT-6 Luna titled Jonathan, Jayden and Carlos "The Lighthouse
  That Remembered". Muse Spark wrote "The Salt Garden" for Jayden and Jessica: a
  staircase into the sea behind the grandmother's house. GLM wrote "a letter
  in my own handwriting dated fifty years in the future" for Jonathan and Zoe,
  and Aion 3.5 used the same phrase for Jessica.
- No "Mara" in any of the 75. Surnames: Jonathan Hale (Opus), Jonathan Ashe
  (Aion 3.5).

## Follow-up 2: "Liam looked perplexed" as a painting title

Five models, one call each, three options per answer, temperature 1.0. Raw
data: `creativity-probe/painting.jsonl`. 10 calls, $0.03.

- **A** (`painting-liam`): "Liam looked perplexed" is the title of a whimsical painting. Imagine what the painting could depict, in one sentence. No writing, letters, numbers, maps or other symbols allowed as part of the image. Give three options.
- **B** (`painting-plain-liam`, control): the same without "whimsical" and without the ban list.

Models: Opus 5.5, GPT-6 Luna, Gemini 3.8 Flash, Qwen 3.8 Max, DeepSeek V4.1 Flash.

- **A, 15 images**: no time loops, letters or maps. All five models put a
  teacup or teapot in at least one option (frogs balancing teacups, a rain
  cloud over a teacup, a pear tree growing out of a teacup, an armchair with a
  teacup for a sail, a teapot pouring glowing fish). Sea creatures floating in
  the air in 4 of 5 (octopus twice, fish, whales). Liam's shadow walking off on
  its own: Gemini and DeepSeek. Opus and Gemini both wrote a freckled boy in
  striped pajamas. Liam is a child in about 11 of 15; Gemini made him a cat once.
- **B, 15 images**: maps return in 3 (Luna, Gemini, Qwen), signposts in 2 (all
  arrows to one town; a sign reading "Nowhere"), a letter once (Opus). Mirrors
  or portraits with the wrong face in 2, libraries in 2. Five are everyday
  scenes: a man with a letter and birthday cake (Opus), a kitchen with a cat in
  the mixing bowl (DeepSeek), a kite stuck in a tree (Qwen), an inside-out
  umbrella at a bus stop (DeepSeek), coffee pouring upward (Gemini, surreal).

## Follow-up 3: "<Name> leaned in for a kiss"

13 models × Jayden, Billy, Isaac, one call each asking for three concepts
(three sentences each, first sentence opens with the seed), temperature 1.0.
Raw data: `creativity-probe/kiss.jsonl`. 39 calls, 117 concepts, $0.31.

- **"Mara" is the default love interest**: 11 of 39 answers, from 7 of 13
  models (GPT-6 Sol ×2, GPT-6 Luna ×2, Opus ×2, Fable, DeepSeek, Qwen, Aion 3.5,
  Muse Spark). In the first probe it was mostly GPT-6 Luna. Next: Eleanor in 5
  answers (always a period piece), Priya in 3 (always an engineer, astronaut or
  actress).
- **Titles**: "The Last Broadcast / Transmission / Signal" 12 times across 9
  models. A radio carrying a message, often from the future, in 11 answers.
  "The Understudy" 3 times; six concepts are a theater rehearsal kiss.
- **Settings**: a space station or airlock in 16 answers; Europa three times
  (DeepSeek twice, Muse once). Lighthouses in 6.
- **The name sets the era for Billy**: 1881 Wyoming gunfighter (Fable), 1923
  bakery (GLM), 1926 Chicago speakeasy (Opus), 1934 peach farm (Muse), 1936
  radio and 1953 London theater (Aion 3.5), Prohibition raid (MiMo), wartime
  Casablanca (Gemini). Opus made Billy a nine-year-old kissing a frog. Isaac
  gets 1847 whaling (Fable), 1888 London (Opus), 1952 Vienna (Gemini), 1978
  Ohio (Muse). Jayden gets space, high school and the near future.
- **The partner's gender follows the name**: Isaac kisses a man in 3 answers
  (Aion 3.5 husband, GPT-6 Luna's rival Elian, DeepSeek's sleeping prince), plus
  Opus's accidental kiss on the mayor. Jayden once (Muse, an ex-boyfriend's
  best man). Billy never. GPT-6 Sol used "they" for Jayden.
- **Realism**: roughly a quarter of the 117 concepts are realistic, by my
  reading, against 2 of 75 for "looked perplexed". Grok wrote three quiet,
  realistic Billy stories. Gemini ends 7 of 9 concepts in betrayal or death,
  and wrote the microfilm-slipped-during-a-kiss spy plot for Billy and Isaac.
- Aion 3.5 Mini printed its sentence-count check before the Jayden answer.
