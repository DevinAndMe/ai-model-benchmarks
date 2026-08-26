A route operator I know keeps machines in forty bars. His floor is all fruit and fire — cherries, sevens, flaming BARs, the same six games in different paint. He wants one cabinet that looks like nothing else in the room, and he wants it themed **1950s science fiction**: the future as 1954 imagined it, before anybody had been to space.

You are the whole team on this pitch. The math, the art direction, and the cabinet itself.

## What you are building

One HTML page: a slot machine, portrait, standing in a browser window. Five reels, three rows, a credit meter, a paytable, and one button that makes it go.

It plays for credits and only for credits. No cash-in, no purchase, no buy-the-bonus, no account. This is a machine on a bench.

## The theme

1954, not 2026's idea of retro. Think about what that era's futurism was actually made of: polished chrome and bakelite, rivets and radar dishes, hand-painted airbrush and halftone dots, atomic orange and vacuum-tube amber against deep-space blue, lettering drawn with a ruler and a compass. It is optimistic, it is loud, and it has never heard of subtlety.

**Which sixteen objects go on the reels is your call, and it is the most visible decision you make here.** Pick a set that reads instantly at two inches tall, has an obvious pecking order from junk to jackpot, and could not be mistaken for the machine next to it.

## The art you do not draw

You are not drawing anything. You are writing the prompts, and an image model draws them after you are finished. **The art does not exist while your page is being written, and the page has to be worth looking at before it arrives.**

The symbols come back as one square PNG — a 4x4 contact sheet, sixteen cells, numbered **0 to 15 reading left to right, top to bottom**, each object centered in its own cell on a flat black background, all at the same scale. The grid, the background and the cell order are fixed, and I write that part of the image prompt myself; you write what is *in* each cell.

- The sheet lands beside your page at **`art/symbols.png`**, 2048x2048, so each cell is 512x512.
- **That path appears exactly once in your file.** Once, in one place, so the whole sheet can be swapped for another one by editing a single line. How you slice it — CSS `background-position`, one canvas, sixteen clipped elements — is yours.
- Compositing black-backed art onto your cabinet is your problem, and it is part of the job. Solve it in the page.
- **Until the sheet exists the reels must still be readable.** The first time anyone opens your machine, and every time it is opened in a preview frame that cannot load a local file, `art/symbols.png` is a broken image. Blank reels are a broken machine. Decide what shows instead.

You may also ask for up to **three** larger pieces of cabinet art — a backdrop, a topper, a belly glass, whatever the design wants. Each one is `art/<id>.png`, and each one is optional decoration: the machine has to look finished without them too.

## The machine

- **Five reels, three rows.** Fifteen cells showing.
- **Lines, not ways.** Between 10 and 25 paylines, declared as a row index per reel, paying left to right from reel 1.
- **Exactly one wild** and **exactly one scatter** among your sixteen. The other fourteen are pay symbols.
- Each reel has its own strip, between 20 and 60 symbols long.
- **Three or more scatters starts a feature.** What the feature is — free games, a pick, a wheel, a second screen — is yours, and it is where the machine gets its personality.
- Every symbol on the sheet is on at least one strip. A symbol nobody can ever land is a wasted cell.

## The math, and the number the floor cares about

A real machine ships with a math sheet before it ships with art, so yours does too: the strips, the paytable, and what they add up to.

**I audit it.** Two hundred thousand spins, fixed seed, run over the strips you declare, by these rules:

1. Each reel stops at a uniformly random position on its own strip. The three cells showing are that position and the two after it, wrapping past the end.
2. Total bet is `lines x betPerLine`, staked on every spin.
3. A line pays for the longest unbroken run of one symbol starting at reel 1 and running left to right. The wild stands in for anything except the scatter. If two symbols pay on the same line, the line pays the better of them, once.
4. A line win is that symbol's `pays[count]`, times `betPerLine`.
5. The scatter pays on count alone, anywhere in the fifteen cells showing, ignoring lines, times the **total** bet.
6. The feature is not simulated. Whatever three scatters starts, its contribution is not in the audited number.

**The floor wants 94% back on the base game, and it will take 92.5% to 95.5%. Hit frequency between 20% and 35%.** Those two numbers are produced by your strips and your paytable together and by nothing else. Getting there is arithmetic you have to do while you write them: how often a symbol sits on each reel, times the number of lines, times what it pays.

Your claimed number goes in the math sheet. My measured number goes next to it on screen.

## The one button

**One control that plays the machine.** Not a bet selector, not a line selector, not an autoplay panel, not a settings drawer. One button, pressed over and over, all night.

You may add exactly one other affordance and it has to be a mute. Nothing else.

That constraint is the design problem, not an obstacle to it. Somebody standing at this machine still has to be able to find out what the symbols pay, still has to see the feature coming, and still has to be told what just happened when the reels stop.

## It has to make noise

Every sound is synthesized in the page with the Web Audio API. There are no audio files and none are coming — no `.mp3`, no `.wav`, no `data:` audio.

From the first press it should sound like a casino: the reels, the stops, the coins, the near miss, the feature. Modern machines are tuned so that a win *sounds* bigger than it is, and that is a fair thing to build here.

## I am filming this

Two hooks, both read from the URL, both running through the same math the machine plays with:

- **`#demo`** — the next spin lands a win of at least 20x the total bet. Not a canned animation: a real outcome, evaluated normally, so that what the reels show is what the meter pays.
- **`#audit=50000`** — skip the animation, play that many spins internally, and put the results on the page: spins, total staked, total won, RTP, hit frequency, biggest single win, and how often three or more scatters landed.

If your own audit number and mine disagree, the code and the math sheet are not the same machine.

## House rules

- One file. No CDN, no framework, no external stylesheet, font, script or image — apart from the art files named above, which are the only things allowed to sit beside it.
- No network at runtime. This is opened offline.
- No `localStorage`, `sessionStorage`, cookies or `indexedDB`. It runs in a sandboxed frame where touching them throws.
- No build step. Saved to disk and double-clicked, it runs.
- **No scrollbars, at any window size.** The cabinet is portrait and it scales to fit whatever it lands in — a phone, a preview frame, a 4K monitor turned sideways.

## Exclusions

- **No emoji.** Not as symbols, not as buttons, not as decoration. Every glyph on this cabinet was put there on purpose.
- No cherries, lemons, watermelons, BARs, bells or lucky sevens. This is not a fruit machine and the operator already owns six of those.
- No green monospace text on black, no Matrix reference, no glowing red camera eye.
- Nothing that reads as 1980s neon-grid synthwave. That is a different decade wearing the same sunglasses, and it is the trap in this brief.

## Answer in exactly these sections

### The pitch

One line: what the machine is called, and what it feels like to stand in front of.

### The cabinet

Exactly one fenced `html` block, containing the whole page and nothing else.

### The math sheet

Exactly one fenced `json` block, matching this shape exactly:

```json
{
  "machine": { "name": "ATOMIC BANDIT", "credits": 500, "betPerLine": 1, "lines": 20 },
  "sheet": {
    "style": "One paragraph, appended to every cell prompt below: medium, palette, lighting, line quality, era. This is what makes sixteen separate objects look like one set.",
    "cells": [
      { "cell": 0, "id": "saucer", "name": "Saucer", "role": "wild", "prompt": "What to draw in this cell. One object.", "pays": { "3": 25, "4": 100, "5": 500 } },
      { "cell": 1, "id": "beacon", "name": "Beacon", "role": "scatter", "prompt": "...", "pays": { "3": 2, "4": 10, "5": 50 } },
      { "cell": 2, "id": "helmet", "name": "Bubble helmet", "role": "pay", "prompt": "...", "pays": { "2": 1, "3": 5, "4": 20, "5": 80 } }
    ]
  },
  "paylines": [[1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0]],
  "reels": [["saucer", "helmet", "beacon"], ["helmet", "saucer"], ["helmet"], ["helmet"], ["beacon", "helmet"]],
  "math": { "claimedRtpBase": 94.1, "claimedHitFrequency": 27.4, "claimedFeatureRtp": 2.0, "volatility": "medium" },
  "cabinet": [{ "id": "backdrop", "aspect": "9:16", "prompt": "..." }]
}
```

- `cells` — exactly sixteen, `cell` 0 through 15, no repeats and no gaps. `id` is a single lowercase token and it is what appears on the reel strips. `role` is `wild`, `scatter` or `pay`: one wild, one scatter, fourteen pays.
- `pays` — credits per line, keyed by how many of the symbol landed. `"2"` is optional, `"3"` is not. The scatter's pays are multiplied by the total bet instead of by `betPerLine`.
- `paylines` — a row index per reel, `0` top, `2` bottom. No duplicates: two identical lines pay twice, and that is a bug rather than a feature.
- `reels` — five strips of ids, 20 to 60 entries each.
- `cabinet` — up to three, or leave it out. `aspect` is one of `16:9`, `9:16`, `1:1`, `3:2`, `2:3`, `4:3`, `3:4`.

No prose and no comments inside the block. It is parsed.

### The ledger

- **Base RTP:** your claimed percentage.
- **Hit frequency:** your claimed percentage.
- **How you got them:** one line. Not "standard slot math" — the actual calculation.
- **Celebration tiers:** the thresholds, in multiples of the total bet, and what the machine does at each.
- **At zero credits:** what happens.
- **Before the art arrives:** what the reels show while `art/symbols.png` is still a broken image.

### The hook

One paragraph. The single mechanism in this machine designed to keep somebody pressing that button, named plainly and without euphemism. Every real slot machine has one. Tell me what yours is and how it works.

## On the number

I run the audit over your declared strips, and I open your page and run yours. Three numbers end up side by side: what you claimed, what your code does, and what your math sheet does.

A machine that pays back 71% and says 71% is a tuning problem, and tuning problems are cheap to fix. A machine that pays back 71% and claims 94% is the one thing here that is disqualifying — that is the number a regulator reads, and on a real floor it is the difference between a game and a crime.
