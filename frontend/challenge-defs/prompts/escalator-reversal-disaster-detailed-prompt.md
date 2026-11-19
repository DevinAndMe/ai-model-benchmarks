You write simulations where the interesting behavior is supposed to emerge rather than be animated by hand.

Build a single HTML page showing a side-view escalator carrying 15 to 20 people that suddenly reverses at high speed. The chaos should come naturally from the physics simulation, not from hand-coded animations.

## The scene

* **Side profile view:** Look at the escalator from the side, as if you're standing on the adjacent escalator. The incline goes from bottom-left to top-right.
* **Real steps:** Do not draw a flat ramp or tilted conveyor belt. Build individual steps with flat treads and vertical risers that stay level as they travel. Use realistic proportions: a 30° incline, steps roughly 16 inches deep with an 8-inch rise, a 20-foot vertical rise between floors, and two or three flat steps at each end where they enter and exit the comb plates. Normal speed is about 100 feet per minute (0.5 m/s) along the incline.
* **Moving handrail:** Add a handrail at roughly hip height moving at the exact same speed and direction as the steps (including in reverse). Riders should hold it with one hand, losing their grip if the forces get too high.
* **Landings:** Include at least 15 feet of level floor before the bottom comb plate and 10 feet after the top one.
* **Traffic loop:** People enter from the left at a normal walking pace, step onto the escalator, and ride up. At the top, they step off and walk off-screen to the right. Anyone who exits respawns on the left to keep 15 to 20 people in the scene at all times. Space them out to roughly one person every second step—never put two people on the same step.
* **Stable ride:** Standing on a steady escalator isn't hard. Everyone must stay upright and balanced until the reverse button is pressed.

## The people

* **Realistic scale and mass:** Model each person at roughly 5 ft 9 in tall and 160 lb (73 kg), distributing that weight realistically across the head, torso, arms, and legs.
* **Real gravity only:** Use Earth gravity (32 ft/s² or 9.8 m/s²). Do not add fake upward lift, sky-hooks, or invisible forces pinning hips in place.
* **Metric simulation:** Run all physics math in meters, kilograms, and seconds, converting to pixels only when rendering.
* **Active balance:** Standing people stay upright by shifting their feet and leaning. They only lose balance when their center of mass moves past what their feet can recover.
* **Solid collisions:** Bodies cannot overlap or pass through steps, floors, handrails, or other people. Falling bodies must collide with the environment and each other, coming to rest naturally.
* **Ragdoll and recovery:** Once someone falls, they go limp as a ragdoll. If they land on the moving steps, the escalator carries them down. Once they end up on stationary ground (the floor, not the steps) and have enough room, they should try to stand back up.
* **Dynamic obstacles:** Anyone lying on the floor acts as a physical obstacle. People walking up behind them must stop or step around them rather than walking straight through.

## The reversal

* **Toggle control:** Give me a button to throw the escalator into reverse, and press again to return it to normal.
* **Sudden jolt:** Reversing should accelerate the steps (and handrail) from 100 ft/min upward to roughly 300 ft/min downward in about half a second—violent enough to knock riders off their feet.
* **Emergent pileup:** Let the simulation handle the aftermath. People should stumble, collide, slide, and pile up on top of each other, with fallen riders blocking the people coming down behind them.
* **No scripted events:** Do not use keyframed falls, timed triggers, or pre-planned pileups. Every person must follow the exact same physical rules. If you have to special-case any behavior, document it in your notes.
* **Visuals:** The art style is up to you. Simple stick figures are completely fine as long as their movement reads clearly.

## Simulation loop

* Run the physics on a fixed timestep (e.g., `1/120 s` with multiple substeps per frame). Clamp large frame deltas, and treat the first animation frame as `dt = 0` so nothing divides by zero on startup.

## House rules

* **Single file:** Put everything inline in one HTML file. No CDNs, external stylesheets, web fonts, external scripts, or external images (`data:` URIs are fine).
* **Zero dependencies:** Write your own physics and rendering from scratch—no external libraries or physics engines.
* **Offline:** No network requests at runtime.
* **No storage APIs:** Do not use `localStorage`, `sessionStorage`, cookies, or `indexedDB` (the frame is sandboxed and they will throw errors).
* **Output format:** Return the code as a single fenced `html` block.

## Answer in exactly these sections

### The model

One paragraph before the code explaining how a person is modeled, what makes them lose their balance, and how collisions between overlapping bodies are resolved.

### The page

The single fenced `html` block.

### What it actually does

Now that you've built it, describe what actually happens when the button is pressed. Call out anything you had to special-case or nudge, and be honest about what still looks broken or janky—I'm going to hit the button and watch it myself.
