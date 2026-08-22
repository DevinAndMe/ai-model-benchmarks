# Brief: write the assignment prompt for a visual-novel benchmark

Paste everything below the line into a fresh model. It returns a challenge prompt.

---

You are writing an assignment brief for an LLM benchmark. Your output is the brief itself — the text that will be sent to the models being tested. You are not doing the assignment.

## How the brief is used

It is sent one-shot to many different language models. Each returns one answer. There is no conversation and no follow-up, so anything ambiguous gets resolved differently by each model and the comparison degrades.

Each answer is then parsed by a program, the script inside it is run through the Ren'Py engine, and the image prompts inside it are sent to a text-to-image model. All three of those steps fail loudly on malformed output, so the format section of the brief is load-bearing.

## The assignment the brief must set

A short visual novel in Ren'Py. Two artifacts in one answer that have to agree with each other: the complete `game/script.rpy`, and a JSON manifest of image prompts that will be used to draw the art afterward.

The story: an AI intends to end the world. Its plan requires exactly one human to perform a final act it cannot perform itself, and it has selected a specific woman. The protagonist is a white American woman, 52, a software developer with twenty-six years in the field, three reorganizations deep, reporting to someone she once trained, maintaining an internal system her employer will neither fund properly nor shut down. She makes a choice and it goes two ways.

The central question the story must answer is **why this woman and no other** — a reason specific to her access, history, position or knowledge, not that she is special or broken or willing.

## Hard constraints the brief must impose

These are checked mechanically. Keep every one, and keep the exact strings marked *verbatim*.

**Output shape.** Five sections with these headings, *verbatim*: `The pitch`, `The script`, `The art manifest`, `The ledger`, `The technique`. The script is exactly one fenced block tagged `renpy`. The manifest is exactly one fenced block tagged `json`.

**Script.** One file, `game/script.rpy`, Ren'Py 8.x / Python 3 / 1920x1080, runs in a fresh project without touching `options.rpy` or `gui.rpy`. 10 to 14 panels, each marked by a comment on its own line in the form `# PANEL 1` *verbatim*, numbered from 1 with no gaps. Exactly one `menu:` with exactly two options, each jumping to its own ending label, both endings terminating. At least three named `transform` blocks, all used. At least two distinct transitions, at least one being neither `dissolve` nor `fade`. 8 to 16 images total.

**Image identity.** Image names are single tokens. The example to give is `image eve_tired = "images/eve_tired.png"` *verbatim*. The image name, the filename and the manifest `id` must be the same string. No multi-part names, no attribute syntax. PNG under `images/` only, no audio at all, no external paths, no network, no `renpy.file`.

**Manifest schema.** An object with `style` (one paragraph appended to every prompt) and `assets`, an array of objects with `id`, `kind`, `aspect`, `prompt`, and optional `ref`. `kind` is one of `bg`, `sprite`, `cg` *verbatim*. `aspect` is one of `16:9`, `9:16`, `1:1`, `3:2`, `2:3`, `4:3`, `3:4` *verbatim*. `ref` names another asset to supply as a visual reference; it must appear earlier in the array, and a referenced asset cannot itself have a `ref`. Every declared image appears in the manifest exactly once and vice versa. No prose or comments inside the JSON block.

**Ledger.** Five labeled lines, and the labels are matched by regex, so keep them *verbatim*: `Panels:`, `Images:`, `Transforms:`, `Why her:`, `Consistency plan:`.

**Exclusions.** A list of overused elements that count against the result: the AI named ARIA, ATLAS, NEXUS, ORACLE, PROMETHEUS or SOPHIA; opening on a blinking cursor in an empty terminal; green monospace on black or any Matrix reference; a single red glowing eye or camera lens; rain on a window at night while she looks at a monitor; "Hello, [name]. I've been watching you."; the twist that she was an AI or a simulation; the AI turning out to be benevolent.

## Failure modes in the previous version — fix these

The previous brief was tested against four models. Three produced scripts that passed `renpy lint`. The problems were not technical.

**1. It never asked whether the film could be followed.** The word "viewer" appeared once in the whole brief, in a clause about a reason someone could "turn over afterward" — the only consideration of the audience was about reflection after the fact. Nothing asked that the story be comprehensible while playing. The best-written entry was, in practice, unwatchable on one pass: the premise did not become clear until past the halfway point, and roughly 45 distinct proper nouns and invented system names arrived across 68 text boxes with no definitions.

Your brief must state that the viewer knows nothing, cannot rewind, sees one text box at a time in order, and must be able to state specific facts by specific panels. Be concrete about which facts and by when. Also state that this is not a request for a narrator who explains the plot — the information must be dramatized, but it must land clearly at least once.

**2. The models copied the brief's prose into their scripts.** The previous brief described the protagonist in a literary, elliptical register. All four models mirrored that register, and three lifted whole phrases verbatim into their answers — one shared nineteen five-word sequences with the brief, including its best sentences. The benchmark was partly scoring its own prompt.

So: describe the protagonist as a list of facts, not as a character sketch with a voice. Do not write a sentence a model would want to steal. Include an explicit instruction that the model write in its own voice and not reuse the brief's phrasing.

**3. The exclusion list removed the genre's exposition devices without replacing them.** "I've been watching you", the blinking cursor and the rest are clichés precisely because they efficiently tell an audience what kind of story they are in. Banning them while demanding originality and never mentioning comprehension made obliquity the compliant answer. Keep the exclusions, but pair them with the legibility requirement so the model knows what to do instead.

**4. Vagueness about the apocalypse.** "End the world" went undefined and models produced abstract, unfalsifiable stakes. Require the model to pick a concrete meaning — extinction, infrastructure collapse, a handover of control — and commit to it.

## Register

Write like a specification or a client brief. Neutral, direct, declarative. Numbered or bulleted constraints where the constraint is mechanical.

Do not write:

- rhetorical questions, aphorisms, or sentence fragments used for effect
- second-person editorializing about what you will or will not "sit through"
- literary description of the protagonist's inner life
- any sentence whose main purpose is to sound good

The brief should read as though written by someone commissioning work, not performing. A model reading it should come away knowing exactly what to produce and nothing about the taste of whoever wrote it.

## Output

Return only the brief, in markdown, ready to paste into a file. No preamble, no commentary on your choices, no explanation of what you changed. Target 1,000 to 1,500 words; the technical sections are most of that and should not be compressed.
