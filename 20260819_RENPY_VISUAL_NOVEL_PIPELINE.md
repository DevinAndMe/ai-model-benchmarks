# Getting `the-eve-protocol` onto a screen

The challenge is one-shot through OpenRouter like every other. Everything after
that happens outside the app, because Ren'Py needs a Python runtime and an SDK
and neither of those belongs in a Next.js dashboard.

This is the whole path, in order. Steps 1 and 2 are `pnpm` commands in
`frontend/`. Steps 3 onward are the Ren'Py SDK and one PowerShell script that
`stage-visual-novel` writes for you.

## Where things live

There is no `renpy` on the PATH. Every command below is the SDK executable by
full path, and `renpy` in a code block is shorthand for the first row here.

| what | path |
|---|---|
| Ren'Py SDK | `[local path]` |
| template project | `[local path]` |
| staged rounds | `[local path]<round>\<model>` |
| image generators | `[local path]` |
| `REPLICATE_API_TOKEN` | `frontend\.env` |

The round is the arena session id — one directory per round, one subdirectory
per model inside it. `pnpm stage-visual-novel` prints the full path of the
first one when it finishes, which is the path to paste.

### Run one

```powershell
[local path] "[local path]"
```

Swap the last path segment for another model in the same round. Add `lint` after
the project path to parse it instead of playing it. The art pass needs the token
in the environment first, which `.env` does not do for a PowerShell session:

```powershell
$env:REPLICATE_API_TOKEN = (Select-String -Path "[local path]" `
    -Pattern '^\s*REPLICATE_API_TOKEN\s*=\s*"?([^"\r\n]+)"?').Matches[0].Groups[1].Value
```

---

## What the model hands in

Two artifacts in one answer, and they have to agree with each other:

- **`### The script`** — one fenced `renpy` block, the whole of `game/script.rpy`.
  10–14 panels marked `# PANEL n`, one `menu:` with two endings, at least three
  named `transform` blocks, images declared as single tokens
  (`image eve_tired = "images/eve_tired.png"`).
- **`### The art manifest`** — one fenced `json` block: a `style` paragraph
  appended to every prompt, and an `assets` array of
  `{ id, kind, aspect, prompt, ref? }`.

**The manifest's `id` is the image declaration is the filename.** That identity
is what makes the rest of this mechanical — nothing downstream ever has to guess
which prompt draws which picture, and nothing ever rewrites the model's script.

`ref` names another asset to hand the image model as a visual reference. It is
the only tool offered for keeping one face across a dozen images, and whether a
model reaches for it is part of what the challenge measures.

---

## 1. Envelope check

```sh
cd frontend
pnpm check-the-eve-protocol            # latest arena round
pnpm check-the-eve-protocol -- --all --verbose
```

Ten seconds, and it decides everything that is arithmetic: panel markers
numbered without gaps, exactly one menu with two reachable ending labels, every
shown image declared, every declared image in the manifest **and vice versa**,
transforms defined against transforms used, two transitions with at least one
that is not a dissolve, and the model's own ledger against all of it.

It does **not** decide whether the script runs. That is `renpy lint`, at step 3.

## 2. Stage the projects

```sh
pnpm stage-visual-novel -- --template "S:\path\to\a-renpy-project"
```

Writes one directory per model under `frontend/_visual-novels/<round>/`:

```
<model-slug>/
  game/script.rpy          the model's bytes, unedited
  game/images/*.png        flat-color stubs, correct aspect, correct filenames
  _art/<id>.json           one request file per asset, style already appended
  art-manifest.json
  art-pass.ps1             generated, in manifest order (-Draft draws it cheap)
  NOTES.md                 pitch, ledger, stub legend, the three commands
```

**`--template`** points at a Ren'Py project you made once with the launcher. It
gets copied as the shell — `options.rpy`, `gui.rpy`, the fonts — with
`game/script.rpy` and `game/images/` left for the model's own. Without it you
get the `game/` payload only, which is not a runnable project.

### 2a. Making the template, once

A template is nothing you write. It is an **empty stock Ren'Py project** — what
the launcher produces from *Create New Project* — and it exists because a model
only ever hands in `game/script.rpy`. A game also needs the chrome nobody writes
by hand: `options.rpy` (title, resolution), `gui.rpy` plus `game/gui/` (fonts,
textbox, namebox, buttons, bars), `screens.rpy` (the dialogue box, the save/load
menus). That is the template's whole job. One template serves every model and
every future round; make it once.

**Do it headlessly.** The launcher's *Create New Project* is not a file copy —
it runs a generator that draws `game/gui/` at the resolution and accent you
pick. That generator is also registered as a Ren'Py command, so the whole GUI
step runs from a shell with no clicking:

```powershell
$SDK = "[local path]"
& "$SDK\renpy.exe" "$SDK\launcher" generate_gui "[local path]" `
    --width 1920 --height 1080 --accent "#7d9db8" --boring "#000000" `
    --template "$SDK\gui" --start
```

`--start` means replace images and code both. It writes `gui.rpy`, `screens.rpy`
and every PNG under `game/gui/` at the size you asked for, and it leaves an
existing `options.rpy` alone — so `config.name` set once survives a regeneration.
Point it at a directory that already holds a `game/`; it edits in place. Clean up
after: it leaves `game/gui/*.bak` and copies a starter `game/script.rpy` that the
stager would ignore anyway.

The SDK's own `gui/` directory is the source template, not a usable project: it
ships two images (`bubble.png`, `thoughtbubble.png`) and expects the generator to
produce the other thirteen. Copying it by hand gets you a project with no textbox.

**Resolution is not cosmetic.** `game/gui/` images are used at native pixel size
inside the virtual resolution, so a 1280-wide `textbox.png` in a 1920-wide project
covers two thirds of the screen. Regenerate rather than editing `gui.init()`.

**The defaults look like defaults.** Two worth changing before anything gets
recorded, both one line in `game/gui.rpy`:

| define | ships as | why change it |
|---|---|---|
| `gui.accent_color` | `#cc6600` orange (`#00b8c3` teal from the SDK template) | reads as stock Ren'Py at a glance |
| `gui.text_font` | `DejaVuSans.ttf` | Ren'Py's default face; every untouched project uses it |

A font has to live under `game/` to load — drop a `.ttf` in `game/fonts/` and
point `gui.text_font`, `gui.name_text_font` and `gui.interface_text_font` at it.
This round uses Constantia, a screen serif, at `#7d9db8` steel blue.

### The stubs are the point

Every asset is written as a flat colored PNG at the aspect the manifest asked
for, under the filename the script expects, **before anything is generated**.
Backgrounds fill the frame; sprites are a standing band with transparent
margins. Color is a hash of the id, so two assets never collide.

So the film runs immediately, as moving rectangles, for free. That is the honest
way to see whether the ATL timing was designed or defaulted — with no art to be
impressed by. Watch all five that way first, then decide which are worth paying
to draw.

## 3. Does it parse

```powershell
renpy "S:\...\_visual-novels\<round>\<model>" lint
```

The real verdict, with a line number. My standing bet is that the crashes
cluster in ATL — `transform` block indentation, `linear`/`ease` outside a
transform, `parallel` misnested — because dialogue and `label` handling is the
part every model has memorized. If a model gets through fourteen panels of
dialogue and dies on a four-line transform, **that is the finding**: write down
the line number before you fix anything.

**The first full round says the bet was wrong.** Four models through lint on
round `88b44a95`, and the ATL count is zero — no transform indentation, no
stray `linear`, nothing. Three lint clean outright. The single failure is
banal: `stealth/ox-alpha` defines `e` and `m` and then narrates nine times with
an undefined `n` (lines 91, 97, 107, 121, 127, 129, 138, 144, 146), which is a
missing `define`, not an animation bug. Worth re-testing on the next round
before the bet is retired, but one round of evidence points the other way.

Lint's blind spot showed up in the same pass and it is worth more than the
crash: `deepseek/deepseek-v4-pro-0813` passes clean at 15 dialogue blocks and
304 words, against ~1,000 words from the other three across a comparable panel
count. Nothing mechanical catches a film that is a third the size. Step 4 does.

## 4. Watch it with stubs

```powershell
renpy "S:\...\_visual-novels\<round>\<model>"
```

## 5. The art pass

```powershell
$env:REPLICATE_API_TOKEN = "..."
& "S:\...\_visual-novels\<round>\<model>\art-pass.ps1"
```

Loops the manifest **in array order** — which matters, because a `ref` asset is
handed the finished PNG of the asset it references, so that one has to exist
first. Each call is `uv run generate_image_via_replicate_nano_banana.py --input
_art/<id>.json`; the result is renamed to `<id>.png` and moved over the stub.

- `-Force` regenerates everything, stubs or not.
- `-Only bg_openplan,eve_tired` does a subset — the one you want when a single
  picture came back wrong.
- Re-running is safe: an image larger than 256 KB is real art and gets skipped,
  because a stub never reaches that size.
- A failed asset is retried (`-Attempts`, default 4) on a growing wait. See
  *The 429 you will actually hit*, below.

The generator lives at
`[local path]`.
Override with `NANO_BANANA_SCRIPT` before staging if it moves.

### 5a. The draft pass, first

```powershell
& "S:\...\_visual-novels\<round>\<model>\art-pass.ps1" -Draft
& "S:\...\art-pass.ps1" -Draft -Via fal      # fal.ai instead of Replicate
```

Same loop, same request files, drawn by **Z-Image Turbo** instead: a few seconds
and about a fifth of a cent a frame, against nano-banana's several cents. Twelve
images cost roughly two cents and two minutes.

This is the pass to run first, every time. It answers everything mechanical —
does every prompt survive a round trip, does every file land on the name the
script declares, is each frame the shape the manifest asked for, does the film
read in real color rather than flat rectangles — and it answers it before you
have decided which of five models is worth paying to draw properly.

**What it cannot answer is `ref`.** Z-Image Turbo is text-to-image only, so a
reference image is dropped with a warning printed on the spot. A draft pass is
therefore *exactly* the run where the protagonist changes person between panels,
no matter how good the model's consistency plan was. Judging that plan on a
draft pass would be scoring a model for something the tooling refused to do.
Only the real pass tests it — and testing it is half of what this challenge is.

Drafts are recorded in `_art/<id>.draft`, which is what keeps the two passes out
of each other's way: the real pass draws over a draft rather than mistaking a
megabyte of Z-Image for finished art, a second draft pass leaves drafts alone,
and neither overwrites the other's work without `-Force`. Re-staging clears the
markers along with the images they described.

Two generators sit behind `-Via`, and both are Z-Image Turbo:

| `-Via` | script | key | notes |
|---|---|---|---|
| `replicate` (default) | `generate_image_via_replicate_z_image_turbo.py` | `REPLICATE_API_TOKEN` | same token as the real pass; throttled under $5 credit |
| `fal` | `generate_image.py` | `FAL_KEY` | honors the exact pixel size asked for |

Override either path with `Z_IMAGE_REPLICATE_SCRIPT` / `Z_IMAGE_FAL_SCRIPT`
before staging, the same way `NANO_BANANA_SCRIPT` overrides the real one.

Neither draft model reads the `aspect_ratio` key that nano-banana takes — on the
Replicate one it is an accepted-and-ignored compatibility field, which would
hand you 1024×1024 squares and no error — so the stager computes pixel
dimensions from the manifest's aspect and passes them explicitly. That is why
there is a `generate_image_via_replicate_z_image_turbo.py` at all rather than a
`--replicate-model` flag on the nano-banana script.

### The 429 you will actually hit

Replicate throttles an account holding less than $5 of credit to **six
predictions a minute with a burst of one**. A loop over a dozen prompts then
fails on its *second* call, with a 429 that the old art pass reported as "no
image came back for bg_desk" — the wrong problem entirely.

Both halves now handle it. The Replicate generators read the reset hint out of
the 429 body and wait exactly that long; the art pass retries a failed asset up
to `-Attempts` times on a growing wait, which covers a generator that fails for
some other reason. Neither costs anything on a funded account. If you can see a
retry at every single asset, `-DelaySeconds 11` pays the toll up front instead
of by round trip.

## 6. Watch it for real

```powershell
renpy "S:\...\_visual-novels\<round>\<model>"
```

Same command as step 4. Nothing about the project changed except the pixels
behind the same filenames.

---

## Notes for whoever runs this next

**Nothing here edits a model's script.** Not the stager, not the art pass. It is
the artifact being scored, and a tool that patches it is a tool that scores
itself. If a script needs a fix to run, make the fix by hand, in a copy, after
the line number is written down.

**Aspect, not resolution.** Stubs are cut to exactly 1080 tall at the manifest's
aspect. Generated images come back at whatever the image model produces for that
aspect ratio — different pixel dimensions, same shape, so composition survives.
If one comes back visibly wrong-sized, `ffmpeg -i in.png -vf scale=-1:1080
out.png` and move on; it is not worth a pipeline step.

Do not expect the number you asked for even when you ask in pixels, and expect
the two draft routes to disagree. A 16:9 frame is requested at 1280×720 both
ways; fal returns exactly that, and Replicate returns 1344×768 because it snaps
to its own 64-pixel grid — 1.75 where you asked for 1.778. A percent and a half
of drift is invisible on screen and chasing it is not worth a line of code, but
it is worth knowing which route did it before you go looking for a bug.

**The art bill.** 8–16 images per model, four or five models. Budget for one
full pass plus a handful of `-Only` retries. Watching with stubs first is what
keeps that number from doubling, and a `-Draft` pass over the whole round costs
about two cents a model — cheap enough that deciding *which* films to draw
properly should never be done off the rectangles alone.

**Two turns, if you want them.** `the-eve-protocol` is `chainMode: "single"`
today. Flipping it to `"chat"` with `maxTurns: 2` in `code-probes.json` gets you
a second round where each model is handed its own traceback and asked to fix it
— "which models can debug their own Ren'Py crash" is a different and possibly
better twenty minutes than the first pass. You would be pasting four tracebacks
by hand, once.
