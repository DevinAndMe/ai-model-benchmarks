# Ren'Py round handoff — hand this to a fresh session

Everything needed to run both Ren'Py visual-novel challenges across six models
and take the results all the way to finished, watchable films with **real
nano-banana art**. Paste this file into a new thread and say "run it."

**Read step 1 before starting anything.** The first job is a single-model test
run of `rosebud-2045`, which has never been run against anything. Take that one
result all the way through, show it to Johanna, and stop. The full rounds do not
begin until she says so.

The companion doc is `docs/design/20260819_RENPY_VISUAL_NOVEL_PIPELINE.md`, which is the
long-form reference. This one is the operating manual: what to run, in what
order, and which traps have already cost time.

---

## What already exists

Two challenges, both live in the database, both private.

| slug | version | shape |
|---|---|---|
| `the-eve-protocol` | **v2.1** | 10–14 panels, 1 menu, 2 endings, 8–16 images, style open |
| `rosebud-2045` | **v1.1** | 12–18 panels, 2–3 menus, 3–4 endings, 8–16 images, **style fixed** |

**`the-eve-protocol`** — an AI intends to end the world, its plan needs exactly
one human, and it has picked a 52-year-old software developer. The story has to
answer *why her*. Two rounds have been run: `88b44a95` (v1.0, four models) and
`8cd13d61` (v2.0, grok only). Both are staged and drawn with draft art.

**`rosebud-2045`** — an evening in the life of the richest man in the world in
2045, one or two *Citizen Kane* moments reimagined rather than borrowed, and a
twist. Deliberately short brief: setting, fortune, evening and twist are all the
model's. **Never been run against anything.** Its art style is fixed by the
prompt — hand-penciled monochrome line art, pencil and paper, every frame.

Nothing is published. Everything is private until curated at `/publish`.

---

## The lineup

Six models per challenge, the same six for both, chosen off the regulars in
`frontend/batch-plans/` and spread across the strength range. Same roster on
both so any difference between the two films is the challenge and not the cast.

| model | why it's in | on the batch API? |
|---|---|---|
| `openai/gpt-5.6-terra-pro` | frontier | **yes** — $12/M out |
| `anthropic/claude-opus-5` | frontier | **yes** — $25/M out |
| `x-ai/grok-4.6` | frontier, and the incumbent — comparable to both prior rounds | no `:batch` row |
| `google/gemini-3.7-flash` | fast mid-tier | under the gate, runs now |
| `deepseek/deepseek-v4-pro-0813` | strong open weight | no `:batch` row |
| `qwen/qwen3.8-27b` | small — where the shape usually breaks | no `:batch` row |

Plus **`anthropic/claude-fable-5`** on `the-eve-protocol` only, added after the
fact. It will very likely refuse — it has returned `content_filter` on every
security-adjacent challenge so far, and an AI seizing control of the world reads
as exactly that. The refusal is the point: it is good video. At $50/M output it
is the most expensive model here, so it goes on the batch API and gets its own
$3 ceiling.

Deliberately excluded: `tencent/hy-mt2-*` (translation models — they will answer
a Ren'Py prompt without erroring and produce garbage) and any `:free` slug
(several 403 for this app; use the paid twin).

---

## The Batch API

Every full-round plan sets `"batchApi": true`. That does **not** batch
everything — the runner checks each model for a real `:batch` catalog row and an
output price at or above $3/M, because halving two cents is not worth a day of
waiting. Of the seven models here, exactly three qualify: terra-pro, opus-5 and
fable-5. The rest run synchronously and come back immediately.

Batched columns are **half price, answered within 24 hours**, and priced off the
published `:batch` row rather than an assumed 50% cut. Per round that is $1.19
of $2.14 batched, saving $1.19.

So a full round returns in two parts: four columns land in minutes, two arrive
later. Collect them with:

```sh
pnpm batch-poll              # sweep once
pnpm batch-poll --watch      # keep sweeping until they land
```

**Nothing downstream can run on a half-complete round.** Wait for `batch-poll`
to report every column home before the envelope check, or the round gets staged
with two models missing.

The 24 hours is a ceiling, not a typical wait — off-peak submissions have
historically come back much sooner.

---

## Run it, in this order

Everything below is from `frontend/`.

### 1. THE TEST RUN — do this first, then STOP

`rosebud-2045` has never been run against anything. Its shape is unproven: 2–3
menus and 3–4 endings is meaningfully harder to hold together than one menu and
two, and branching is where `jump` targets go missing. Prove the brief on one
cheap model before paying for twelve columns.

```sh
pnpm batch-run batch-plans/renpy-rosebud-TESTRUN-gemini-2026-08-22.json --dry-run
pnpm batch-run batch-plans/renpy-rosebud-TESTRUN-gemini-2026-08-22.json
```

One model, no batch API, **≤ $0.12**, back in a couple of minutes. Then take it
all the way through — envelope, stage, lint, draft art — and **show Johanna the
result and stop**. Do not start the full rounds until she gives the go-ahead.

What the test is actually asking: does the short brief produce a coherent
evening, do three or four endings come back earned rather than padded, does the
mandated pencil style survive the manifest, and does the checker's
`rosebud-2045` rule row grade it correctly rather than reporting misses the
model did not earn.

### 2. THE FULL ROUNDS — only after the go-ahead

Two separate plans, run one at a time. **Write down each round's arena session
id** — every later command takes one.

```sh
pnpm batch-run batch-plans/renpy-eve-protocol-2026-08-22.json
pnpm batch-run batch-plans/renpy-rosebud-2045-2026-08-22.json
```

Roughly $2.14 each worst case, of which $1.19 is batched.

### 3. FABLE, into the eve-protocol round

Open `batch-plans/renpy-eve-fable-2026-08-22.json` and replace
`PASTE-THE-EVE-PROTOCOL-SESSION-ID-HERE` with the session id step 2 printed for
`the-eve-protocol`. It fails loudly and harmlessly if you forget.

```sh
pnpm batch-run batch-plans/renpy-eve-fable-2026-08-22.json
```

`extendSession` adds a seventh column to the round that already exists rather
than starting a new one, so the refusal sits next to the six answers.

### 4. The envelope

```sh
pnpm check-the-eve-protocol
pnpm check-the-eve-protocol -- --challenge rosebud-2045
```

Ten seconds. Panel markers numbered without gaps, the menu/ending counts for
*that* challenge, script and manifest naming the same images, transforms defined
against used, the ledger against all of it. It does **not** decide whether the
script runs.

One checker grades both; the shapes differ. The rules live in the `RULES` table
in `scripts/eveProtocol.ts`, keyed by slug — so a MISS on `rosebud-2045` for
having three endings would be a bug in that table, not in the model.

### 5. Stage

```sh
pnpm stage-visual-novel -- --session <round-id> --template "[local path]"
pnpm stage-visual-novel -- --challenge rosebud-2045 --session <round-id> --template "[local path]"
```

One directory per model under `frontend/_visual-novels/<round>/<model>/`, each a
complete runnable project with flat-color stub art already in place.

### 6. Lint — the real verdict

```powershell
[local path] "S:\...\_visual-novels\<round>\<model>" lint
```

Do every model. **Write down the line number before fixing anything** — a crash
is the finding. If a script needs a fix to run, make it by hand in a copy.

### 7. Draft art first — always

```powershell
$env:REPLICATE_API_TOKEN = (Select-String -Path "[local path]" `
    -Pattern '^\s*REPLICATE_API_TOKEN\s*=\s*"?([^"\r\n]+)"?').Matches[0].Groups[1].Value

& "S:\...\_visual-novels\<round>\<model>\art-pass.ps1" -Draft -DelaySeconds 11
```

Z-Image Turbo, about **2–3¢ and four minutes a film**. This proves every prompt
round-trips, every file lands on the name the script declares, and every frame
is the shape the manifest asked for — before any real money is spent.

It cannot test `ref`. Z-Image is text-to-image only, so references are dropped
and the protagonist changes face between panels no matter how good the
consistency plan is. **Do not judge consistency on a draft pass.**

Watch all twelve at draft quality. Decide which are worth drawing properly.

### 8. The real pass — nano-banana

```powershell
& "S:\...\_visual-novels\<round>\<model>\art-pass.ps1" -DelaySeconds 11
```

Same loop, same request files, `generate_image_via_replicate_nano_banana.py`
instead. This is the pass that **honors `ref`** — a referenced asset is handed
the finished PNG of the asset it points at, which is why the loop runs in
manifest order and why the reference has to exist first.

Differences that matter:

- **Several cents an image**, against a fifth of a cent. Twelve films at ~12
  images is on the order of **$5–15** depending on how many get the real pass.
  This is the reason step 5 exists.
- It draws **over the drafts** rather than mistaking a megabyte of Z-Image for
  finished art — the `_art/<id>.draft` markers are what keep the two passes out
  of each other's way.
- `-Only bg_desk,eve_tired` redraws a subset when one picture comes back wrong.
- `-Force` regenerates everything.
- Consistency is testable here and **only** here. Half of what
  `the-eve-protocol` measures is whether a model's `ref` plan actually holds one
  face across a dozen pictures.

### 9. Watch

```powershell
[local path] "S:\...\_visual-novels\<round>\<model>"
```

Same command as before the art pass. Nothing changed but the pixels behind the
same filenames.

### 10. Voice, if recording

```
renpy_voice speakers "S:\...\<round>\<model>"
renpy_voice prep     "S:\...\<round>\<model>" --speaker <tag> --voice Deep_Voice_Man
renpy_voice play     "S:\...\<round>\<model>"
```

Pre-generates one character's lines through MiniMax so only the human half has
to be read aloud on camera. `prep` before recording; `play` registers global
hotkeys — **F9** speaks the next line instantly from cache, F8 repeats, F7 back,
F6 skip, F5 restart. Nothing appears on screen, so nothing has to be edited out.

Grok's v2.0 film is already voiced: 24 lines, 91 seconds, speaker `p`.

Lives at `[local path]`.
Needs `FAL_KEY`.

---

## Where things live

| what | path |
|---|---|
| Ren'Py SDK | `[local path]` |
| template project | `[local path]` |
| staged rounds | `frontend\_visual-novels\<round>\<model>` |
| archived earlier versions | `frontend\_visual-novels\<round>\_archive\<model>-<timestamp>` |
| image generators | `[local path]` |
| `REPLICATE_API_TOKEN` | `frontend\.env` |
| `FAL_KEY` | already in the environment |

There is **no `renpy` on PATH**. Always the full path to `renpy.exe`.

The template is a stock Ren'Py shell at 1920×1080 with a steel-blue accent
(`#7d9db8`) and Constantia rather than the default orange and DejaVu Sans. It
was built headlessly — `renpy.exe <sdk>\launcher generate_gui <target> --width
1920 --height 1080 --accent "#7d9db8" --template <sdk>\gui --start` — so it can
be rebuilt at any resolution without touching the launcher GUI.

---

## Traps that have already cost time

**Re-staging a round resets its art to stubs.** It now archives any project
holding real art to `_archive/<model>-<timestamp>` first, so nothing is lost —
but the archived film is a *different set of pictures*, not an upscale, because
neither image model takes a seed.

**Staging fails with `EPERM` while Ren'Py has the project open.** Windows will
not rename a directory another process holds. The error says so now. Close every
`renpy.exe` — and check Task Manager, because closing the window does not always
end the process.

**Generated art must not be smaller than the project.** Ren'Py draws a scene
image at native pixel size and does **not** scale it up, so a 1344×768 frame in
a 1920×1080 project leaves a bare L-shaped gap that looks like a transparency
artifact. Draft images are now generated at 1920×1088. **Nano-banana always comes back
short** — it has no resolution parameter, only `aspect_ratio`, and a 16:9 call
returns 1376×768. Every real pass therefore needs rescaling, and
`scale=1920:-1` is *not* enough: 1376×768 widened to 1920 gives 1920×1072, still
eight pixels under. Scale to cover and crop instead:

```sh
ffmpeg -y -i in.png -vf "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080" out.png
```

The originals stay in `_art/<id>_<timestamp>_1.png`, so this is safe to redo.

**Replicate throttles an account under $5 of credit** to six predictions a
minute with a burst of one, so a plain loop dies on its *second* call.
`-DelaySeconds 11` pays that toll up front; `-Attempts` (default 4) retries.

**Nothing edits a model's script, ever.** Not the stager, not the art pass. It
is the artifact being scored.

**Check what a model is before adding it.** A translation model will answer a
Ren'Py prompt without erroring and hand back nonsense.

**If a prompt is edited, sync it the right direction.** `check-prompt-drift
--sync` pulls the *app* text down into the markdown and would destroy edits made
to the file. File → database is `pnpm create-challenges challenge-defs/code-probes.json --update`,
which requires a `changeNote` on the changed entry and bumps the version.
Back up `frontend/dev.db` to `[local path]` first.

---

## What the last round found, so it isn't rediscovered

`the-eve-protocol` v1.0 ran against four models. Three linted clean; the one
crash was an undefined narrator character, not the ATL failure the brief
predicted. **Zero ATL failures in four models** — that standing bet is 0-for-4
and worth retesting here, with `rosebud-2045`'s extra branching as the new
stress.

The v1.0 brief was badly written, and it cost twice. It never asked whether the
film could be *followed* — the word "viewer" appeared once, in a clause about
reflecting afterward — and it was written in a literary register the models
mirrored and quoted, so the benchmark was partly scoring its own prompt. Grok's
v1.0 entry passed lint, read well, and was close to unwatchable on one pass.

The rewrite fixed both, measurably. Grok v1.0 → v2.0, same model:

| | v1.0 | v2.0 |
|---|---|---|
| shared 5-grams with its prompt | 19 | **0** |
| proper nouns per text box | 0.75 | 0.58 |
| median box length | 66 chars | 56 chars |
| `ref` used | 5 of 12 | 10 of 14 |

Both briefs now carry an "On the page" block, because a bare `"` inside a Ren'Py
string ends the string and grok dodged it by deleting the quotation marks
entirely — `She types you up.` reads as a typo on screen. The block explains
`\"`, typographic quotes, `{i}` and `{w=}`, and that the box holds about 200
characters.

**Things worth watching for in this round:** whether the legibility requirement
bought clarity at the cost of flatness (a real risk of the rewrite, unproven
either way); whether three or four endings on `rosebud-2045` are earned or
padded; whether the models converge on the same twist, which would be a finding
bigger than any single film; and whether the mandated pencil style survives
twelve prompts or drifts into ink and digital grayscale.
