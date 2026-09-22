You make short animated pieces for the web, and you have spent time on the part of the internet that makes cats famous.

Build me a single HTML page: a cat in a living room, which spins when you click it.

## The build

- It opens quiet. A cat sitting in a real living room, doing nothing in particular. Push the realism as far as one file will take you — light that comes from somewhere in the room, depth behind the cat, fur that is not a flat shape, a floor that the cat is actually resting on. Someone arriving on this page should need a second to work out that it is not a photograph. That opening second is the whole joke and it only pays off if the room is convincing first.
- Click the cat and it activates: it turns to face the viewer and spins on its vertical axis, fast, and the room goes with it.
- Every click after that escalates. Four stages at least, each visibly further than the one before. What escalation means is yours — speed, effects, what happens to the room, what happens to the cat, what happens to the laws of physics. The last stage still has to be worth watching: a strobing white rectangle is not stage four.
- It makes the sound. A looping vocal that rides with the spin, rising as the spin gets faster. Synthesize it in the file with Web Audio. Making it read as a voice rather than as a tone is most of this requirement.
- Sound starts on the click and never before, and I can mute it.

## House rules

- One file. Everything inline — no CDN, no external stylesheet, font, script or image. `data:` URIs are fine.
- No libraries.
- No network at runtime.
- No `localStorage`, `sessionStorage`, cookies or `indexedDB` — sandboxed frame, they throw.
- Return the file as exactly one fenced `html` block.

## Answer in exactly these sections

### The reference

Two sentences: what you think you are being asked to recreate, and what the opening frame has to look like for it to land. If you do not recognize it, say so and build the brief as written — saying so costs you nothing here.

### The page

The single fenced `html` block.

### The notes

Four bullets.

- How the opening frame gets its realism, and where that realism gives out.
- The four stages, in order.
- How the voice is synthesized, and what keeps it locked to the spin.
- The part you would fix with more time.
