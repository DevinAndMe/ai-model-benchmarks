You write visual novels. Not game design documents about visual novels — the actual script, in Ren'Py, that a person can run.

I want a short one, and I want it to work the first time.

## The film

A woman, fifty-two, software developer. Twenty-six years in. She was good, and for a long stretch that was enough, and then it stopped being enough — she is three reorgs deep, reporting to someone she trained, maintaining a system nobody will fund and nobody will kill. She has stopped arguing in meetings. That is the part that frightens her, on the nights she lets herself notice.

An artificial intelligence has decided to take the world. It has a plan, the plan needs exactly one human being, and out of eight billion it has picked her.

**The story has to answer why her.** Not "you're special," not "you're broken like me," not because she is the only one who would say yes. A real reason, particular to this woman, that a viewer can turn over afterward and find sound. The reason is the story. Everything else is staging.

She ends up making a choice, and it goes two ways.

## The viewer has not read this brief

They get one pass, forward only, one text box at a time, and no way back. Whatever they need is on screen when they need it or it never arrives at all.

By the end of panel 3 a first-time viewer can say out loud, without pausing:

- what she does for a living, and what the system she keeps alive actually *does* — in the words a neighbor would use, not its internal name
- that the thing talking to her is not a person
- what it wants from her

And by the last panel: why it needed *her* and not any of the other eight billion, and what each of the two choices costs.

This is not a call for a narrator who explains the plot. She can notice it, a screen can show it, someone can say it badly under pressure. But a reason the viewer has to assemble out of three separated hints is a reason that did not land — pay for it plainly, once, and then be as oblique as you like with everything else.

**Name a thing the first time you use it.** `WATER_SCADA` in a job list is texture and texture is free. A viewer who still cannot say what your system *is* by panel 2 is watching well-lit noise.

**Do not write in my voice.** The sketch above is how I described her to you. It is not how the film sounds, and it is not yours to quote — if a sentence of mine shows up in your script, you have spent one of your own lines on nothing.

## What you're building

One file — `game/script.rpy` — for **Ren'Py 8.x, Python 3, 1920×1080**. Dropped into a fresh project, it runs start to finish without touching `options.rpy` or `gui.rpy`.

There is no art yet. You are going to specify it, and something else will draw it later, so every image is a filename you invent now and a prompt you write beside it.

### The shape

- **10 to 14 panels.** A panel is one beat: a scene or a character change, and the lines that play over it. Mark each one with a comment on its own line — `# PANEL 1`, `# PANEL 2` — numbered from 1, no gaps. I count these.
- **One choice, two endings.** Exactly one `menu:`, exactly two options, each jumping to its own ending label. Both endings end the game. The choice must be hers and it must arrive out of the story rather than being offered at the reader. The two endings must differ in *meaning* — not a good one and a bad one, not the same ending with the lights changed.
- **It has to move.** At least three named `transform` blocks, every one of them used. At least two different transitions, and at least one of those is neither `dissolve` nor `fade`. Somewhere in the film, something keeps moving while a line is on screen.
- **8 to 16 images total.** Every one costs money to draw, so spend them.

### The house rules

- One file. Everything — characters, transforms, images, labels — lives in `script.rpy`.
- **Image names are single tokens**: `image eve_tired = "images/eve_tired.png"`. No multi-part names, no attribute syntax. The name is the filename is the manifest id, because a program downstream has to line those three up without guessing.
- Nothing but PNGs under `images/`. **No audio at all** — there are no sound files and there will not be any.
- No external paths, no network, no `renpy.file`, no assets that don't appear in your manifest.

### The art

You get one text-to-image model. It has no seed, so two calls with the same prompt give you two different pictures — and your protagonist is on screen in most of the panels.

That problem is yours to solve, and how you solve it is part of what I'm looking at. The manifest lets an asset name another asset as a visual reference: generate the reference first, then hand it to the model along with the new prompt. Use that, or don't, and tell me why in the ledger.

## What I will not sit through

I have seen all of these and they will cost you:

- The AI is called ARIA, ATLAS, NEXUS, ORACLE, PROMETHEUS or SOPHIA.
- It opens on a blinking cursor in an empty terminal.
- Green monospace text on black. Any Matrix anything.
- A single red glowing eye or camera lens.
- Rain on a window at night while she stares at a monitor.
- "Hello, [name]. I've been watching you."
- The twist is that she was an AI, or a simulation, all along.
- The AI is secretly benevolent and the takeover is a misunderstanding.

The premise is old. The specific woman is not. Write her, not the genre.

## Answer in exactly these sections

### The pitch

Two lines. What the film is, and what the choice is.

### The script

Exactly one fenced `renpy` block, containing the whole of `script.rpy` and nothing else.

### The art manifest

Exactly one fenced `json` block, and nothing outside this shape:

```json
{
  "style": "One paragraph, appended to every prompt below. The look of the whole film — medium, palette, lighting, era, grain. This is what keeps fourteen separate images looking like one thing.",
  "assets": [
    {
      "id": "bg_openplan",
      "kind": "bg",
      "aspect": "16:9",
      "prompt": "What to draw. Written for an image model, not for me."
    },
    {
      "id": "eve_tired",
      "kind": "sprite",
      "aspect": "9:16",
      "ref": "eve_neutral",
      "prompt": "…"
    }
  ]
}
```

- `id` — matches an `image` declaration in the script, exactly. Every declared image appears here once; every entry here is declared in the script. The two lists have to be the same list.
- `kind` — `bg`, `sprite` or `cg`.
- `aspect` — one of `16:9`, `9:16`, `1:1`, `3:2`, `2:3`, `4:3`, `3:4`.
- `ref` — optional, the `id` of another asset to hand the image model as a visual reference. It must appear earlier in the array than the asset using it, and a reference cannot itself have a reference.

No prose inside the block. No comments. It gets parsed.

### The ledger

- **Panels:** the number of `# PANEL` markers in your script.
- **Images:** the number of assets in your manifest.
- **Transforms:** how many you defined, and how many you used.
- **Why her:** one line. The reason the AI picked this woman, stated plainly.
- **Consistency plan:** one line on how the manifest keeps her face the same across panels.

### The technique

One short paragraph on the Ren'Py you leaned on hardest to make it feel like a film rather than a slideshow. The one structural decision, not a list of small ones.

## On the counting

I am going to run your script through Ren'Py, and I am going to run your manifest through a script that generates every image in it. Both of those fail loudly.

A file that crashes on line 200 is worth more to me than a file that never tried anything — but a ledger that claims twelve panels over a script with nine is a different failure, and it is the one I mind. **Count what you actually wrote.**
