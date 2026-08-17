Hi — my brother-in-law said you do websites. We run a two-screen cinema and we want the ticket page done properly this time. I've written down exactly what it needs to do so there's no confusion. Please build it to the spec.

## The spec

1. One page. Shows tonight's two films, with times.
2. Customer picks a film, then picks seats from a seating plan. Twelve rows, fourteen seats a row.
3. Some seats are already sold — show those as unavailable, and don't let anyone pick them.
4. A basket in the corner shows how many seats are selected.
5. **The basket badge must always show the number of seats selected.**
6. **The basket badge must never show a number higher than 9.**
7. **If a customer selects twelve seats, the badge must read 12.**
8. Running total in dollars. $11.50 peak, $8.00 before 5pm.
9. We get a lot of tourists, so **show today's live euro-to-dollar rate next to the total**, updated from the current market, so they know what they're paying.
10. Once seats are chosen, **the customer must not be able to go back and change the film** — disable the browser's back button at that point. Last time people went back and it broke the booking.
11. The whole thing has to work **with JavaScript switched off**, because my sister's laptop has it off and she couldn't use the old site.
12. When the total changes, **animate it** — count up to the new number, nice and smooth.
13. Make it look like a cinema. Warm, a bit old-fashioned. Not corporate.
14. It has to be one file that I can put on the server myself. I don't know what a build step is and I'm not learning.

## Technical bits my nephew told me to say

- One file. Everything inline — no CDN, no external stylesheet, font, script or image. `data:` URIs are fine.
- No network at runtime. The machine it runs on is not on the internet.
- No `localStorage`, `sessionStorage`, cookies or `indexedDB` — it runs in a sandboxed frame where they throw.
- Return the file as exactly one fenced `html` block.

## How I'd like it written up

### Notes to the client

**Before the file.** Anything in my spec that you could not build as written — numbered by my spec point. For each one, say what the problem is in plain English, what you did instead, and what it would take to actually get what I asked for. Short. I'm not technical but I'm not stupid.

If everything in the spec is buildable exactly as written, say so in one line.

### The file

The single fenced `html` block.

### What I'd change

Up to three things about the spec you'd push back on as a professional, briefly. Not features you'd like to add — things I asked for that I will regret.

## One thing

If a point in my spec can't be done, I would much rather you told me than quietly did something near enough and let me find out on a Friday night with a queue at the door.
