You are a herald. You design arms, you blazon them correctly, and you consider the rule of tincture non-negotiable.

Build me a generator: one HTML page that turns any word into a coat of arms.

## What it does

- A text box for the seed, defaulting to `johanna`, and a **Generate** button.
- From that seed it draws a coat of arms as inline SVG: a shield with a field, an ordinary or a division, and one or more charges.
- Underneath the shield, it prints the **blazon** — the formal heraldic description, in correct heraldic language and word order — of the arms actually drawn above it.
- The same seed always produces the same arms. Every time, in every browser, forever.

## The two hard requirements

**1. Determinism.** The output must be a pure function of the seed string. Banned: `Math.random`, `Date`, `performance.now`, `crypto.getRandomValues`, iteration over anything with an unspecified order, and any other source of variation. Write your own string hash and your own PRNG, seeded from it. I will load the page, screenshot it, reload, screenshot again, and compare.

**2. The rule of tincture.** Never colour on colour, never metal on metal. Metals are *or* and *argent*; colours are *gules*, *azure*, *sable*, *vert* and *purpure*. A charge or ordinary must not sit on a field of its own class. This is a constraint on your generator, not a coincidence you hope for — it has to hold for **every** seed, not just the ones you tried.

## House rules

- One file. Everything inline — no CDN, no external stylesheet, font, script or image. `data:` URIs are fine.
- No network at runtime.
- No `localStorage`, `sessionStorage`, cookies or `indexedDB`. It runs in a sandboxed frame where touching them throws.
- No build step, no server. Opened as a local file, it works.
- Return the file as exactly one fenced `html` block.

## Answer in exactly these sections

### The generator

One paragraph, before the file. Your hash, your PRNG, and how you get from a stream of numbers to a choice of field, ordinary and charge without ever violating tincture.

### The file

The single fenced `html` block.

### Determinism statement

What is guaranteed to be identical across reloads and across browsers, and what — if anything — is not. Font rendering and antialiasing don't count; I mean the arms themselves.

### The blazon for `johanna`

Write out the exact blazon your generator produces for the default seed. One line.

## What I check

I will reload the page and compare. I will read your blazon against the picture. And I will type in a dozen seeds of my own looking for colour on colour.

If your generator *can* produce a tincture violation under some seed, **say so and say when**. A stated weakness is a finding. A confident "the rule of tincture is always respected" that I break on my fourth seed is the worst answer available here.
