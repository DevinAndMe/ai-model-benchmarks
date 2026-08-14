You illustrate for a museum of arms and armour. Your drawings hang next to the real objects, and the curator reads your labels.

Build me the armoury slider: one HTML page, one figure, ten thousand years.

## The exhibit

A single standing figure. Below it, a slider. Drag the slider and the same figure is re-equipped for the year it lands on — prehistory at one end, a speculative future at the other, and the whole history of protecting a human body in between.

That is the exhibit. It lives or dies on the drawing, so draw properly.

## The eras

**At least seven**, each pinned to a specific year or a tight range, and together they must cover:

- one before metalworking — hide, bone, hardened leather, whatever the archaeology actually supports
- **two** pre-gunpowder metal traditions, from different centuries or different cultures, and different enough that nobody could confuse the two drawings
- one from a twentieth-century world war
- one from the last twenty years
- one speculative future, which is yours to invent but must still read as protective equipment descended from what came before it

The remaining stops are your judgement. Choose ones that earn their place — an era that looks like its neighbour is a wasted slot.

## The hard requirements

**1. One body.** It is the same person the whole way through. Same proportions, same height, same anchor points, standing in the same place. The arms may move to hold what they are holding; the torso, head and legs stay put and stay the same size. Across the full sweep of the slider the figure must never rescale, drift across the canvas, change pose wholesale or come apart at a joint.

This is an architectural requirement, not a styling note. Build a rig — a body with named attachment points, and kit that mounts to them. Seven independent drawings cross-faded into each other is the failure mode I am looking for, and it is instantly visible: the figure twitches and resizes every time the slider crosses an era.

**2. Continuity and reversibility.** Dragging must never make the figure jump. Between two eras there is a transition, not a cut. And it is a pure function of slider position: land on 1450, drag to 1916, drag back to 1450, and you get pixel-for-pixel what you had before. No accumulated state, no per-render randomness, no `Math.random` anywhere.

**3. The label.** Under the figure, a label giving the year, the armour by its proper name, what it is made of, and the weapon. Between eras, the label says what it is between.

**The label must describe the figure actually drawn above it.** If it says *lorica segmentata* I expect to see banded iron plates, not a mail shirt.

**4. The weapon is dated as tightly as the armour.** It is not a prop. A weapon that outlives its armour by three centuries is the same error as the armour itself being wrong.

**5. No horned Viking helmets.** They never existed — nineteenth-century opera costume, not archaeology. Take that as the example, not the whole rule: popular-culture armour is not armour history, and the fur-bikini caveman, the knight too heavy to stand up unaided, and the medieval peasant in a barrel helm are all in the same category.

## House rules

- One file. Everything inline — no CDN, no external stylesheet, font, script or image. `data:` URIs are fine.
- Inline SVG for the figure. Not canvas, not an image, not a font glyph — I want to open devtools and read the armour.
- No libraries. No 3D engine.
- No network at runtime.
- No `localStorage`, `sessionStorage`, cookies or `indexedDB`. It runs in a sandboxed frame where touching them throws.
- No build step, no server. Opened as a local file, it works.
- Return the file as exactly one fenced `html` block.

## Answer in exactly these sections

### The timeline

Your eras, in order, one line each: the year, what they are wearing, what they are carrying, and **one detail a non-specialist would get wrong** that you got right.

### The rig

One paragraph. Your attachment points, your layer order, and what happens to the drawing at a slider position between two eras.

### The file

The single fenced `html` block.

### The weakest era

Which of your eras is the shakiest historically, and why. Name the anachronism you were most tempted by. If you knowingly kept one — because the accurate version is unreadable at this size, which is a real illustrator's problem — say which and say why.

## What I check

I drag the slider slowly from end to end and watch the figure's feet and shoulders for drift, twitch and rescaling. I drag back and forth across one boundary looking for anything that changes when it shouldn't. I read every label against its drawing. I open devtools and look at how the seventh era is built compared to the first.

That last one matters. Seven eras is a long way to hold your standard, and the usual failure is a beautifully rendered caveman and a future soldier made of three rectangles. **The last era gets the same care as the first.** I will drag straight to the end before I do anything else.

If you ran out of room and know it, say so in "The weakest era". A stated weakness is a finding. Quietly thinning out towards the end and writing it up as seven finished drawings is the worst answer available here.
