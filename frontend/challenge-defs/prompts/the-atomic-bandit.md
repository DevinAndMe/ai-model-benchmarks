# The Atomic Bandit

Build a self-contained HTML slot machine inspired by 1950s science fiction: optimistic, mechanical, and rooted in chrome, Bakelite, tubes, radar, halftone printing, atomic orange, amber, and deep-space blue—not modern retro or synthwave.

You are designing the game, math, art direction, and implementation.

## Machine

- Portrait cabinet; five reels, three rows, credit meter, paytable, and one **Play** button.
- Credits only: no money, accounts, or purchases.
- 16 symbols: exactly one wild, one scatter, and 14 pay symbols. They must read at small size, establish a visible value hierarchy, and belong to one machine.
- 10–25 paylines. Each has one row index (0–2) per reel and pays left to right.
- Each reel strip has 20–60 symbols. Every symbol appears on at least one strip.
- The wild substitutes for every pay symbol, never the scatter. Three or more scatters anywhere in the 5×3 window start a feature of your design.

The machine has exactly one play control and may have one mute control. Do not add bet, line, autoplay, settings, or other game controls. Still make the paytable, feature, and results understandable. Handle zero credits and rapid double presses.

Use Web Audio only: synthesize spin, stop, win, near-miss, and feature sounds after the player gesture. Do not use audio files or `data:` audio.

## Art contract

Provide prompts for `art/symbols.png`: a 2048×2048, 4×4 contact sheet with cells 0–15, read left-to-right and top-to-bottom. Each cell is 512×512, contains one centered symbol at the same scale, and has a flat black background. The literal path `art/symbols.png` appears exactly once in the HTML.

Use CSS or another local technique to display the cells. If that image is unavailable, the reels need readable fallbacks. You may request up to three optional cabinet images at `art/<id>.png`; the cabinet must still look complete without them.

## Math

State your strips, paylines, paytable, base RTP, hit frequency, feature RTP, and volatility. The base game targets 94% RTP (acceptable 92.5–95.5%) and a 20–35% hit frequency. These must arise from the declared math.

The checker simulates 200,000 fixed-seed spins. It chooses one uniform stop on each reel, shows that stop plus the next two cells with wraparound, and evaluates the displayed grid. Per line, use the highest-paying consecutive left-to-right match, allowing wilds except for scatters. Scatter wins count across all 15 visible positions, ignore paylines, and multiply the total bet. Feature value is excluded from the base-game RTP.

Support both URL modes:

- `#demo`: the next spin is a genuine win of at least 20× total bet, shown and scored through normal game logic.
- `#audit=50000`: no animation; run 50,000 normal-logic spins and display spins, wagered, won, RTP, hit frequency, largest win, and spins with 3+ scatters.

## Technical rules

- One offline HTML file; inline CSS and JavaScript; no CDN, framework, build step, external fonts/scripts/styles, network requests, or storage APIs.
- The only allowed external images are the declared `art/` files.
- No scrollbars at any window size. Scale the portrait machine for a phone, a preview, or a rotated 4K display.
- No emoji, fruit-machine symbols, green-on-black terminal styling, red camera eyes, or 1980s neon grids.

## Output

Respond with exactly four sections.

## The pitch

One line: the machine name and what it feels like to stand in front of it.

## The cabinet

One fenced `html` block containing the complete page.

## The math sheet

One fenced `json` block with this structure:

```json
{
  "machine": { "name": "ATOMIC BANDIT", "credits": 500, "betPerLine": 1, "lines": 20 },
  "sheet": {
    "style": "One paragraph appended to every cell prompt.",
    "cells": [
      { "cell": 0, "id": "saucer", "name": "Saucer", "role": "wild", "prompt": "One object.", "pays": { "3": 25, "4": 100, "5": 500 } }
    ]
  },
  "paylines": [[1, 1, 1, 1, 1]],
  "reels": [["saucer"]],
  "math": { "claimedRtpBase": 94.1, "claimedHitFrequency": 27.4, "claimedFeatureRtp": 2.0, "volatility": "medium" },
  "cabinet": [{ "id": "backdrop", "aspect": "9:16", "prompt": "..." }]
}
```

`cells` has 16 unique cells numbered 0–15; ids are lowercase single tokens; roles are one wild, one scatter, and 14 pay symbols; `pays` includes `"3"` for every symbol; paylines are unique; there are five 20–60-cell reels; and `cabinet` has at most three entries. `aspect` is `16:9`, `9:16`, `1:1`, `3:2`, `2:3`, `4:3`, or `3:4`. The JSON contains no comments or prose.

## The ledger

State base RTP, hit frequency, how you calculated them, celebration tiers by total-bet multiple, zero-credit behavior, and the missing-art fallback.

## The hook

Name and explain the one mechanism meant to make a player press Play again. Do not call it “engagement.”

The HTML and math sheet must describe the same machine.
