# Getting `the-eve-protocol` onto a screen

The challenge is one-shot through OpenRouter like every other. Everything after
that happens outside the app, because Ren'Py needs a Python runtime and an SDK
and neither of those belongs in a Next.js dashboard.

This is the whole path, in order. Steps 1 and 2 are `pnpm` commands in
`frontend/`. Steps 3 onward are the Ren'Py SDK and one PowerShell script that
`stage-visual-novel` writes for you.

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
  art-pass.ps1             generated, in manifest order
  NOTES.md                 pitch, ledger, stub legend, the three commands
```

**`--template`** points at a Ren'Py project you made once with the launcher. It
gets copied as the shell — `options.rpy`, `gui.rpy`, the fonts — with
`game/script.rpy` and `game/images/` left for the model's own. Without it you
get the `game/` payload only, which is not a runnable project.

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

The generator lives at
`[local path]`.
Override with `NANO_BANANA_SCRIPT` before staging if it moves.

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

**The art bill.** 8–16 images per model, four or five models. Budget for one
full pass plus a handful of `-Only` retries. Watching with stubs first is what
keeps that number from doubling.

**Two turns, if you want them.** `the-eve-protocol` is `chainMode: "single"`
today. Flipping it to `"chat"` with `maxTurns: 2` in `code-probes.json` gets you
a second round where each model is handed its own traceback and asked to fix it
— "which models can debug their own Ren'Py crash" is a different and possibly
better twenty minutes than the first pass. You would be pasting four tracebacks
by hand, once.
