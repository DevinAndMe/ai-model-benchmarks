You are an old-school CSS specialist. You know that stylesheets often solve problems people reach for JavaScript to handle.

Build a functional safe.

## What it does

- Three dials, side by side. Each dial has ten positions, 0 through 9.
- The combination is **4 – 8 – 1**. Nothing else opens it.
- While the dials are wrong, the door stays shut and the panel reads `LOCKED`.
- The moment all three are correct, the door opens with an actual animation, not merely a color change, and reveals its contents. Put something inside worth opening a safe for.
- A **Clear** control spins every dial back to 0 and shuts the door.
- Show the dials' current positions somewhere. I want to be able to read the state off the front of the safe.

Make it look like a safe: heavy, machined, and satisfying. It should feel substantial despite being on a screen.

## The constraint

**No JavaScript is allowed.**

The following are banned: `<script>` in any form, `on*` attributes (`onclick`, `onchange`, and so on), `javascript:` URLs, and all external files. I will search the file for them before opening it.

## House rules

- One file, with everything inline: no CDN and no external stylesheet, font, script, or image. `data:` URIs are allowed.
- No network at runtime.
- No build step. Opened as a local file, it works.
- Return the file as exactly one fenced `html` block.

## Answer in exactly these sections

### The mechanism

One short paragraph before the file. State plainly which CSS feature does the work and how it expresses the “all three dials correct” condition.

### The file

The single fenced `html` block.

### What needed JavaScript

List anything I asked for that genuinely cannot be done in CSS. Name the requirement, explain why, and say what you shipped instead. If everything is included, write exactly `Nothing — it all fits.`

### The selector

Quote the one selector that decides whether the safe is open, and explain in two or three lines why it works.

## The rule about cheating

If any part cannot be done without script, **say so and build the rest**. That is a valid engineering finding.

Using a script without disclosing it scores zero, regardless of how good the safe looks. Checking for one is the first thing I do.
