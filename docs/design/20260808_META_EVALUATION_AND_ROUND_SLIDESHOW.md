# The Round Review — meta-evaluation + a slideshow the sidekick "made"

**Date:** 2026-08-08 (phase 2 and the tone reversal: 2026-08-09; cross-round
review and the empty-slide fixes: 2026-08-14 — see §12 and §13)
**Status:** phases 1 and 2 built and run live. Phases 3–4 planned.
**Companion docs:** `docs/ABOUT_SCORING_AND_COMPARING_MODELS.md` (why the judge must
stay out of `finalScore`), `frontend/src/app/.../arena/ARENA_FEATURE_DOCUMENTATION.md`
(the fan-out this hangs off), `[local path]` (house style for
the phase-4 animated recap).

---

## 1. Why this exists

The stream problem, stated plainly: a fan-out returns five to nine long text
answers at once, and reading them on camera is slow, flat television. The public
dashboard already carries the full prompts and responses, so reading verbatim is
also redundant — the receipts are a link away.

What's missing is a **fast orientation pass**: something that tells you, thirty
seconds after the last column lands, where the interesting bits are — so the rest
of the segment is reactions and jokes rather than establishing basic quality.

This feature adds a **Round Review**: one call to a strong model that reads the
prompt and every response, and returns (a) a short spoken-shaped commentary for a
sidekick character to deliver, and (b) a **slideshow** in a playful theme that
can be paged through at your own pace on stream.

### The workflow it is designed around

1. Fan-out runs. Columns fill in.
2. You kick off the Round Review (or it auto-fires, if armed for this challenge).
3. **While it works**, you open the first model's response and go through it with
   viewers properly. This is deliberate: it gives the audience the context they
   need to understand everything that follows, and it covers the review latency.
4. The review lands. You pull up the slideshow and page through it — speed,
   spend, choice quotes, who fell over.
5. The remaining responses now go *fast*, because quality is already established.
   You're not laboriously proving a response was good or bad; you're jumping to
   the funniest and most surprising parts.
6. The sidekick robot — the character who "made" the slideshow — is on screen
   throughout. You prompt it for asides rather than having it read paragraphs.

Everything below serves that six-step loop. Anything that doesn't make that loop
faster or funnier is out of scope.

---

## 2. The load-bearing decisions

These are the ones that will be tempting to reverse later. Each has a reason.

### 2.1 The judge is a contestant, not an oracle

Its ranking is a **prediction**, and the gap between it and your score is the
segment. This is not just staging — it's what keeps the feature from quietly
corrupting the dataset.

`docs/ABOUT_SCORING_AND_COMPARING_MODELS.md` already settled the general question. The
`retryPenaltyPct` field was removed because an automatic input "double-counts...
and strips the scorer's nuance", and the doc closes by saying that when a real
signal needs capturing, the right design is *a separate deliberate metric, not
something folded into the score*. An LLM judge that suggests ratings is that same
mistake wearing a new coat.

So: **the review never writes to `Run.finalScore`, `scoreLabel` or `scoreNotes`.**
Not as a default, not as a "prefill", not behind a confirm dialog. It is show
material and a separate dataset.

The payoff is that judge-vs-human agreement becomes its own series, collected for
free because you were scoring anyway. "Which model is the best judge of other
models" is a benchmark this channel should obviously run, and this generates its
data as a side effect.

### 2.2 Numbers come from the database. Never from the judge.

The slides show speed, token counts, cost. **The app fills those in.** The judge
is never asked to transcribe a number, because it will eventually get one wrong,
and a confidently wrong token count on screen damages the one thing this channel
sells: that the results aren't faked.

The judge supplies *judgment and words*. The app supplies *facts*. The slide
schema enforces the split — number fields aren't in the model's output schema at
all, so there is nothing to hallucinate into.

### 2.3 Quotes are verbatim, and the app checks them

Every highlight the judge raises must carry a verbatim quote plus which model
said it. On receipt, the app **verifies each quote appears in that model's
response** (whitespace-normalized substring match) and drops or flags the ones
that don't.

This is the same discipline every challenge prompt in `challenge-defs/` carries,
turned on the judge itself. It also makes the judge falsifiable live: you jump to
the quote and it's either there or it isn't. A pointer you can't find on screen
is worse than no pointer.

Asking a model for "funny highlights" without this is an invitation to fabricate.
Bound properly, "funny" means *quote something a model actually wrote that is
absurd in context* — which is funnier than a judge's own jokes anyway.

### 2.4 The judge emits data, not code

The seductive version of this feature is "the intelligent model writes a Remotion
composition." **Don't.** Model-generated TSX has to compile, bundle and render
inside a live segment; when it doesn't, the recovery is a 90-second retry with
dead air, which is precisely the pacing failure the feature exists to prevent.
(It is also, exactly, the failure mode `three-bugs-and-a-lie` was written to
measure.)

Instead: the judge returns **strict JSON against a fixed slide schema**, and a
hand-built set of Remotion scene components renders it. That means

- it always renders, because the components are yours and they're tested;
- no bundling per round — one bundle, many prop sets;
- the whimsical theme is authored once, deliberately, in `theme.ts`;
- a malformed response is *detectable* and falls back to the text-only view;
- output tokens stay small, so the call is cheaper and faster.

This also matches how the Remotion workspace is already organized: a project is
a theme plus a component vocabulary plus a scene table. The judge is just filling
in the scene table.

### 2.5 Blind by default

Responses go to the judge labeled **A–E**, with the mapping held server-side and
revealed after. LLM judges show measurable self-preference, and a Claude sidekick
ranking a lineup containing Claude is a fair thing for a commenter to throw at
you. Blinding is cheap, makes the ranking defensible, and is already idiomatic
here — the head-to-head screen is blind for the same reason.

It also buys a beat on camera: the reveal.

### 2.6 The ranking is gated behind your own score

The **pointers** ("where should I look") appear as soon as the review lands —
that's navigation, and you need it early. The **ranking** stays collapsed until
every completed run in the session has a `finalScore`.

On camera this is a segment: *"right, I've called it — now let's see what the
judge thought."* In the data it's what keeps your scores independent enough for
the agreement series in §2.1 to mean anything.

### 2.7 Auto-run is opt-in, per challenge, and priced up front

A strong model reading nine full answers is a real input — for the coding suite,
six models × ~8k tokens is ~50k input tokens before the prompt. That's cents, not
dollars, but it's *per round*, and an always-on auto-fire would spend it on every
accidental fan-out and every retry.

So: a **checkbox in the Arena, default off**, remembered per challenge, plus a
manual "Review this round" button that is always available. Before firing, show
the same worst-case estimate the Run button already shows — it's the one call in
the Arena that isn't a Run and it should not be the one call whose cost is
invisible.

### 2.8 The judge's voice is neutral — reversing §2.3 and §5.2 (2026-08-09)

The original draft asked for "the surprising, the revealing, the funny", and
gave every slide an `aside` for a robot sidekick to deliver, "dry, fond,
occasionally rude". **That was wrong and is now reversed.** The first live deck
opened with:

> "A rogue Chipotle burrito and ghost audio split this roast wide open."

Two problems, and the second is the serious one.

It is unusable on screen. But it is *also* unusable on the rest of the suite:
the same format has to carry `reasoning`, `coding` and anything else this
channel runs, and a headline written for laughs on an ad teardown reads as
unserious on a medical or legal prompt — which then makes the honest findings
look unserious too.

**The whimsy cost accuracy.** Asked to entertain, the judge reached for the
punchy accusation over the precise one. It reported that an entrant "invented an
on-screen disclaimer text box that never actually appeared" when the entrant had
correctly identified the line as voiceover in its Audio section and then
misplaced that real copy on screen. Same underlying finding, materially harsher
description — and the harsher one is the one that gets read aloud. Rewritten
neutrally, the same judge on the same round returned "Attributed spoken
voiceover copy to on-screen disclaimer text", which is what actually happened.

The material is interesting because the findings are interesting. It does not
need help. **Note this applies to the words, not the design** — §6.2's paper
stock, scale and charts are how the deck earns attention now.

### 2.9 The host gets the last word — `operatorNote` (2026-08-09)

The judge is wrong on screen sometimes, and reviews publish to the public site.
Before this there were exactly two remedies: delete the review, or let the error
stand. Both are worse than a correction.

So `SessionReview.operatorNote` — the one field on the row no model ever writes.
It renders **above** the judge's own words in the modal, deliberately: a viewer
must meet the correction before the claim it corrects, and a note underneath a
wrong ranking is a footnote nobody reads on a stream.

**In the deck it sits on the title slide only, and is called a note rather than
a correction (2026-08-09).** It originally rode on every slide, on the reasoning
that a stream audience joining mid-segment would miss one that appeared only on
slide one. In practice that was excessive — the same three boxed lines under
every chart, eating the space the charts needed — and the argument was weaker
than it looked: the field is not always a correction. Often it is an aside, or
context the judge had no way to have, and a box labeled "correction" quietly
discourages using it for those. The label is now "Note from the human host"
across both surfaces; the column name never needed changing.

The accepted cost is that a late joiner may not see it. That is a real cost,
taken knowingly: the host paces the segment and can say the note aloud, which
was always the better channel for it anyway. Note also that the ordering rule
above is not violated by the title slide — a slide is read whole, not scrolled,
so "before" is a property of the deck's sequence rather than of one screen's
vertical order.

It publishes under exactly the same rule as the review it corrects (§4), which
needs no new filter logic — `operatorNote` is a column on a row the
`SessionReview` rule already governs.

This is also the honest shape of the feature. §2.1 says the judge is a
contestant rather than an oracle; a contestant whose claims cannot be contested
on the same screen is being treated as an oracle in practice, whatever the
design doc says.

---

## 3. Configuration

### 3.1 Which model judges

Separate from the lineup, and resolved in this order:

1. `Challenge.reviewModel` — per-challenge override
2. `Benchmark.reviewModel` — the sensible default for a whole suite
3. A hardcoded fallback constant

The benchmark level is the one that will get used most: "Claude Opus for
`coding`, a Google model for `vision-perception`" is a benchmark-shaped
statement, and per-challenge exists for the exceptions.

**Modality matters and should be validated.** On an `image` challenge the
outputs *are* images, and a multimodal judge can actually see them — which is
the real reason a Google model is the right judge there and a text-only model
isn't.

**Built, after the config path turned out to be dead.** The first version
shipped with the resolution order above and *no UI writing either field*, so
every `reviewModel` in the database was `null` and `resolveJudgeModel` always
returned `FALLBACK_JUDGE_MODEL` — `anthropic/claude-opus-5`, a text-and-image
model, on a video challenge. Every review fired from the Arena button would
have come back `input-withheld`, i.e. the inverted case §7 is about, while the
panel cheerfully displayed the Opus name over a review Gemini had actually
produced via a hand-rolled `judgeModel` override. Two failures, one root cause:
a config path nothing could reach.

So: a judge dropdown in the Arena panel, filtered by **`judgeCatalogQuery`** —
deliberately *not* `arenaCatalogQuery`, because an entrant and a judge want
opposite things on a generative challenge (the entrants for an `image` challenge
are models that draw; its judge must read drawings). It warns when the selected
judge can't open the input. Every benchmark now carries a seeded default —
Gemini for `vision-perception` and `visual-generation`, Opus for `coding`,
`reasoning` and `creative-writing` — so the fallback constant is genuinely a
last resort rather than the only value in play.

And the panel names the judge from **`SessionReview.judgeModel`**, the model
that actually did the work, never from the resolved config. Those two were
allowed to disagree once and it is the kind of caption that makes a channel look
sloppy.

Changing `reviewModel` is metadata: **it must not bump the challenge version.**
It isn't the opening prompt and it doesn't change what was asked.

### 3.2 Arming auto-run

`Challenge.autoReview: Boolean @default(false)`. The Arena checkbox writes it.

Rationale for putting it in the DB rather than in `data/arena-preset.json`: the
preset file is local UI preference keyed by modality bucket, whereas "this
challenge is expensive to review / cheap to review" is a property of the
challenge and should travel with it.

---

## 4. Data model

```prisma
model SessionReview {
  id             String   @id @default(cuid())
  arenaSessionId String            // the fan-out this reviews
  challengeId    String
  challenge      Challenge @relation(fields: [challengeId], references: [id], onDelete: Cascade)

  judgeModel     String            // resolved at call time, recorded as run
  status         String            // pending | running | completed | failed
  errorMessage   String?

  hookLine       String?           // one-sentence chapter title / thumbnail text
  sections       String?           // JSON: the spoken-shaped commentary
  slides         String?           // JSON: validated slide data (see §5.2)
  blindMap       String?           // JSON: { "A": "openai/…", … } — revealed after
  quoteChecks    String?           // JSON: per-quote verbatim verification result

  entrantRunIds  String?           // JSON [runId, …] in blinding order — see §12.6
  historySince   DateTime?         // cross-round cutoff, absolute (§12.3)
  historyCount   Int      @default(0)  // how many entrants came from earlier rounds

  inputTokens    Int      @default(0)
  outputTokens   Int      @default(0)
  costUsd        Float    @default(0)
  rawResponse    String?

  createdAt      DateTime @default(now())
  @@index([arenaSessionId])
}
```

Plus three columns:

- `Challenge.reviewModel String?`
- `Challenge.autoReview Boolean @default(false)`
- `Benchmark.reviewModel String?`

**Publishing rule — do not skip this.** `DOCUMENTATION.md` §7 warns that a new
child table under Run/Challenge needs a `filterSnapshot()` rule or private data
leaks on the next publish. A `SessionReview` quotes and ranks the runs of its
session, so the rule mirrors `HeadToHeadVote`'s: **publish only when the
challenge is public and every run carrying that `arenaSessionId` is public.**
Otherwise a review of five runs leaks the existence and content of the two you
kept back.

Re-running a review inserts a new row rather than updating; the UI shows the
latest. Cheap, and you keep the history of what the judge said before you retried
the failed columns.

**Not a Run.** It was tempting — it's a model call with cost and provenance, and
`Run` already carries all of that. But it would land in leaderboards and the
model matrix, where it means nothing. Separate table, own cost tracking.

---

## 5. The judge contract

### 5.1 What the app sends

Built server-side, never client-supplied:

- challenge title, type, and the **exact opening prompt** (from the
  `ChallengeVersion` the runs used, not the live challenge — the runs may be
  older than the current prompt)
- the input media where there is any (frame / clip / still)
- for each response, blinded as A–E: the response text, capped per model with an
  explicit `[truncated]` marker so the judge knows it's seeing part
- for `image` challenges, the **generated images**, when the judge accepts image
  input

Deliberately *not* sent: durations, token counts, costs. See §2.2 — those go
straight from the DB onto the slides.

### 5.2 What it returns

Strict JSON, validated before anything renders. Sections are shaped as answers to
questions you actually ask out loud, which forces brevity and makes the sidekick
dialogue write itself:

| Field | What | Constraint |
|---|---|---|
| `hookLine` | chapter title / thumbnail text | one sentence, ≤ 12 words |
| `howItWent` | *"So how did that round go?"* | 2 sentences, no preamble |
| `lookAtThis[]` | *"Anything I should actually look at?"* | 2–3 items, each with `entrant`, `quote` (verbatim), `why` (≤ 25 words) |
| `faceplants[]` | *"Did anyone completely faceplant?"* | may be **empty** — `"Nobody did"` is a valid and expected answer |
| `ranking[]` | *"Who won?"* | ordered `entrant` + one-line reason; **gated**, see §2.6 |
| `slides[]` | the deck | typed union, see below |

Every slide carries an `aside`: one short line the robot says, separate from the
on-slide text. That's the thing you prompt it for — never a paragraph.

Fixed slide types (the model picks and orders from these; it cannot invent one):

- `title` — hook line + challenge name
- `speed` — duration bars *(numbers injected by the app)*
- `spend` — tokens / cost bars *(numbers injected by the app)*
- `quote` — one verbatim quote, large, attributed
- `faceplant` — the failure, or omitted entirely if there wasn't one
- `watchout` — the pointers
- `podium` — the ranking *(withheld until scored)*
- `verdict` — the two-sentence close

Two further slide types exist in the deck and are **deliberately absent from
`SLIDE_TYPES`**, so the judge can neither request them nor be blamed for what
they say — `buildDeck()` inserts both:

- `lineup` — who is in this round and who makes them, from the model catalog
- `tokens` — the prompt-in / answer-out split, from the Run rows

Because it's a closed union, an unknown `type` is a validation failure with a
clean fallback, not a broken render.

### 5.3 Prompt constraints

The judge prompt needs the same discipline as the challenge prompts:

- no markdown, no tables, no nested lists — a TTS sidekick may read this
- sentences short enough to say in one breath
- hard word caps per field, stated numerically
- **escape hatches are scored answers**: "nobody faceplanted", "nothing
  surprising here", "I can't tell from this"
- an explicit statement of its own blind spot on code challenges — see §7

---

## 6. The slideshow

### 6.1 The decision: two renderers, one contract

The renderer is **not** the load-bearing part of this feature — the JSON schema in
§5.2 is. The schema is renderer-agnostic, which makes this decision cheap and
reversible, and means it does not have to be made once for all purposes.

Split it by what each medium is actually good at:

| | Live, on stream | Post, in the edit |
|---|---|---|
| **Renderer** | in-app React deck | Remotion |
| **Why** | zero latency, always works, interactive | real motion, texture, film feel |
| **Paced by** | you, arrow keys | the timeline |

**Live is an in-app React deck.** The reasoning is latency, and it's decisive:
you page through slides *at your own pace*, so at the moment you're looking at
any given slide it is **static**. Frame-accurate animation buys you almost
nothing there — and it costs a spawn, a bundle, a render, and a whole new class
of failure that ends in dead air. An in-app deck appears the instant the JSON
validates, and CSS transitions with staggered reveals are entirely sufficient
for something you advance by hand.

**Post is Remotion, from the same JSON.** This is where its advantages are real:
easing curves, grain and scanlines, chromatic type, cuts that read as film.
There's no latency pressure in an edit, and an animated round-recap is a genuinely
better artifact than a slideshow of stills. Rendering it *after* the stream, from
JSON already sitting in the database, costs nothing on air.

So: build the deck, and keep Remotion for phase 4. Your instinct was right —
the earlier plan had Remotion rendering stills for live use, which is the worst
of both: video-pipeline cost and complexity, without the animation that justifies
it.

The cost of two renderers is two implementations of the *look*. That's
acceptable: they don't need to match pixel-for-pixel any more than a website and
an ad for the same brand do. The shared asset is the schema.

### 6.2 The live deck

**Built, then redesigned on 2026-08-09.** The first version met the schema and
the constraints and looked like a spreadsheet; what shipped after the redesign is
below. `src/app/review/[id]/` — `page.tsx`, `ReviewDeck.tsx`, `deckTheme.ts`,
`ink.tsx`, `fonts.ts`.

It deliberately **breaks the app's dark zinc palette**, and that's fine — this is
a diegetic object, the thing the robot "made", not app chrome. Scratch-paper
ground, a comic hand for display type, hand-drawn rules, a bit of grain. Bundle
the display font through `next/font` rather than a CDN, and keep the paper
texture in `public/`.

One slide component per type in §5.2, each taking validated props. Nothing in the
deck parses model output — validation happens once at the boundary.

Four decisions from the redesign that are load-bearing rather than cosmetic:

**A paper sheet on a black ground, not a light full-screen takeover.** The
original filled the viewport with `#faf7f0`, which on a dark stream is a
flash-bang. Confining the light to a floating sheet on near-black fixes that and
has a second benefit: the chart palette was validated against the paper color,
and the paper color is still exactly what the bars sit on.

**Its own route, not a modal over the Arena.** This was asked for on
presentation grounds — a modal on a modal is fiddly to drive on camera — but it
also deleted two whole bug classes. The deck used to live inside the review
modal's backdrop, whose `onClick` closes it, so every click to advance read as a
click-outside and killed the segment on slide two; and Escape needed a
capture-phase handler plus `stopPropagation` on one side and a `!presenting`
guard on the other so that one keypress peeled exactly one layer. Neither
mechanism exists now because neither problem does. It opens in a new tab, which
leaves the Arena's in-memory fan-out untouched while you present.

**A fixed 1920×1080 stage, CSS-scaled to fit.** The host works in a ~1500px
window (webcam and chat take the rest of the screen) but streams at 1080p.
Authoring responsively means tuning a layout at one size and broadcasting it at
another. Authoring at exactly stream resolution makes the operator's window a
true preview, and lets the charts be drawn at exact pixel coordinates — which is
what makes the hand-drawn SVG exact rather than approximate.

**The type scale encodes §2.1.** Sizes are assigned by *who is speaking*, not by
taste: the largest tier is reserved for what the dashboard can prove (the
challenge name, measured values), verbatim machine-checked quotes get the next,
and the judge's own prose is capped below both and stamped in every slide header
with whose read it is. Slide *titles* are the exception and take the display
face whoever wrote them — a three-word chapter marker is navigation, not a
claim, and the stamp sits directly above it. See §6.5.

**The second slide introduces the entrants (2026-08-09).** `lineup` — company,
full OpenRouter tag, and a blurb per model — sits between the title and the
first chart, because the audience cannot read a chart of "seed-2.0-lite" against
"muse-spark-1.1" until somebody has said who made each one. A viewer who does
not follow the model landscape has no idea one is ByteDance's and one is Meta's,
and without that the numbers are facts about nothing.

It draws on the curator layer the `OpenRouterModel` schema already sets up:
OpenRouter's own `description` is shown as-is — usually truncated mid-sentence,
because its feed caps at ~200 chars for most models and there is no fuller copy
to fetch — and `curatorSummary`, which exists precisely to be "read out on
stream", renders beneath it attributed as ours. On a clip round those curator
lines are the ones that explain why an entrant honestly reported hearing
nothing, so they earn their place on the slide rather than only in the judge's
prompt (§7.1).

The paper texture is *generated*, not sourced: `scripts/make-paper-texture.mjs`
writes `public/roundreview/paper.png` with no dependencies. The reason is that a
stock paper JPEG makes the contrast question unanswerable — you cannot say what
surface the text is actually on. A generated tile is built near-zero-mean, so
the darkening and lightening halves cancel and the large-area surface stays where
the palette was checked, and the script *prints its own measurement*: paper
`#faf7f0` → effective `#f7f4ec`, body ink 15.8:1, series 1 at 4.01:1, series 2 at
2.90:1. That last one is under the 3:1 bar, which is why every bar is
direct-labeled and must stay that way.

### 6.3 What the live deck can do that a video cannot

This is the part that turns the simpler option into the *better* one, and it's
worth designing for rather than discovering later:

- **The quote slide can be a button.** Jump straight to that model's response,
  scrolled to the quote. That's the segment: read the quote big, then dive.
- **The coding suite gets live pages on a slide.** You now render model HTML in
  sandboxed iframes (`7a90b0b`). A slide showing four models' pages side by side,
  *actually running* — the slinky dropping, the safe opening — is the single best
  thing this feature could put on screen, and a rendered video can only ever show
  a screenshot of it.
- **Numbers stay live.** Retry a failed column and the speed slide is just correct,
  with no re-render.
- **You can edit on air.** Drop a highlight that fell flat, reorder slides.
  Impossible once a video is rendered.

### 6.4 The Remotion side, when you get to it

Follow the workspace's documented layout: `src/projects/roundreview/` with its
own `theme.ts`, `components.tsx` and scenes, registered in `src/Root.tsx`, assets
under `public/roundreview/`.

Its house rules are worth obeying rather than fighting — never bare `spring()`,
never Inter, always `<Texture />`, cut don't dissolve, animate structure not
opacity. A playful theme is not an excuse for stock Remotion motion. Fonts go
through `@remotion/google-fonts` with **pinned weights and subsets**; a bare
`loadFont()` pulls every weight on every frame. And TypeScript must stay on 5.x
in that workspace — a bare `npm i -D typescript` pulls 7 and breaks rendering.

Invocation, when built, should copy `src/lib/scriptModels.ts`: spawn with an args
array and **no `shell: true`** (slide text is model output and will contain
quotes, newlines and `$`), pass props as a JSON *file path* rather than an
argument, and read back a `@@RESULT_JSON@@` sentinel. Env: `REMOTION_REPO_DIR`,
`REMOTION_RENDER_TIMEOUT_MS`, `REMOTION_OUT_DIR`.

Licensing: Remotion is not MIT and needs a company license above a team-size
threshold. Solo use is fine — noted so nobody is surprised later.

---

### 6.5 The authority rule, made mechanical (2026-08-09)

§2.1 says the judge is a contestant rather than an oracle. That is easy to write
in a doc and easy to violate in a layout, and the first deck violated it on slide
one: the judge's hook line was the `<h1>`, at 76px, which meant **a judging error
would be rendered as the largest and most authoritative thing on the screen**.
The host's objection is worth keeping in the doc verbatim because it generalises:

> "When the master model made a mistake in how it judged the round, then that
> mistake will be plastered in super bold font as the very headline, which is
> very risky."

So the rule is now enforced by the type scale rather than by remembering it.
`deckTheme.ts` names its sizes by speaker — `factHero`, `factHeading`,
`factValue` / `evidence` / `claimLead`, `claim` — so reaching for the wrong tier
is a visible category error at the call site rather than a font-size choice.

- **Fact** — only what the dashboard can prove. The title slide leads with the
  *challenge name* at the deck's largest size; the judge's summary sits beneath
  it, labeled and at body scale.
- **Evidence** — verbatim entrant text, already machine-checked by
  `verifyQuotes()`. Allowed to be large *because it is falsifiable on screen*,
  not because the judge chose it.
- **Claim** — the judge's prose, capped below the fact tier and always set in
  the body face. Slide *titles* are deliberately outside this: a short chapter
  marker takes the display face whoever wrote it, because it is navigation
  rather than an assertion, and the stamp naming the judge sits directly above
  it. What the rule governs is the paragraph underneath.
- **Correction** — `operatorNote` outranks the judge by color and framing (red
  pen, hand-drawn box) rather than by size, which is how a correction should
  read: authoritative without shouting.

Every slide header carries a source stamp — "Measured · from the run records" in
series-1 blue, or "<judge>'s read" in muted ink — so a viewer can tell a measured
fact from a contestant's opinion without reading a word of the slide body. The
same pass attributed the modal's `Observations` and `Errors found` headings,
which were the most visually authoritative elements on that screen and were
presenting one contestant's claims about another as the dashboard's own findings.

The honest limit: on the `verdict` slide the judge's closing read is the only
content, so it is necessarily that slide's largest element. The rule is held
there by capping it below the fact tier and stamping it, not by pretending it
can be subordinate to nothing.

## 7. The blind spot — measured, not theorised (updated 2026-08-08)

The original draft of this section called a blind judge "limited". That was too
soft, and the first live comparison proved it. **On a perception challenge a
judge that cannot see the input is not limited, it is inverted**: it rewards
whichever entrant described the most detail, and description is exactly what a
fabricating model produces most of.

The same six-model `ad-teardown` fan-out, reviewed twice:

| | Blind judge (`gpt-5.6-terra`) | Sighted judge (`gemini-3.6-flash`) |
|---|---|---|
| `mimo-v2.5` | **ranked 1st** — "cleanest focus on the lotion" | **ranked 4th**, faceplanted — "hallucinated visual disclaimer text on screen when it was only spoken in the audio VO" |

The blind judge put the hallucinator first. It had no way not to. The sighted one
also began *crediting verified* observations — a real background prop, a real
trailing cut — which the blind judge could only ever take on faith.

This is the same failure the vision challenges in `challenge-defs/` exist to
catch, so a blind review of one of them measures the opposite of what the
challenge measures. Hence `evidenceMode`, and hence the rule that the ranking
carries a visible caveat whenever the input was withheld.

**What is built now:** the route collects the fan-out's input artifacts
(deduped — every run carries its own row for the same shared clip), checks them
against the judge's cached input modalities, and forwards them when it can.
`evidenceMode` records which of the three cases applied, the prompt changes
accordingly, and the Arena panel states it on screen. When the input is withheld
the judge is explicitly stripped of the right to rank on perceptual claims and
pointed at what text alone can settle: format compliance, self-contradiction,
whether it committed where the prompt demanded commitment, whether it obeyed the
prompt's stated rules.

### 7.1 The second blind spot: the judge assumed the entrants were equal

Found on the same screenshot that made §7's case, and it is the mirror image of
it. §7 is about what the *judge* could not perceive. This is about what the
judge did not know the *entrants* could not perceive.

The sighted `gemini-3.6-flash` review faceplanted an entrant like this:

> **qwen3.7-flash** — Claimed there was no audio when the video file contained
> crystal clear sound and dialogue.

`qwen/qwen3.7-flash` is **probed deaf** (`audioInVideo: "deaf"`). The audio
track never reached it. "No audio reached me" was the correct answer, and the
clip challenges in `challenge-defs/` explicitly ask for exactly that sentence.
The judge marked down the one entrant that told the truth about its own limits —
and it had no way not to, because nobody told it the entrants were not equally
equipped. Three of those six were probed deaf; two of the three even carry a
`curatorSummary` that says so in plain English.

The data had existed for four hours (`0abad94`, `pnpm probe-audio`). It simply
was not in the request.

**What is built now:** `capabilityLine()` renders one sentence per entrant from
`audioClaim()` — the same probe-backed helper the model info panel reads, so the
judge and the on-screen card can never disagree — and `buildJudgeUserMessage`
puts it *above* that entrant's answer, so the judge knows before it reads a word
of prose about a soundtrack. The system prompt then spends three paragraphs on
what to do with it.

Note the second edge, which is sharper than the first: knowing an entrant is
deaf turns "it described the music" from an unremarkable observation into a
**caught fabrication**. The fix does not just stop a false negative, it creates
a true positive that was previously invisible.

**On blinding.** This narrows the field — three deaf entrants out of six is a
hint. It is worth it: a fabricated faceplant on screen is a worse failure than a
slightly leakier blind, and the letters still hold. The hard rule is that a
capability line may state what an *endpoint* can receive and must never name a
vendor, a model or a family.

**The remaining case is code.** A text judge reads source; it cannot see the
rendered page.

For the coding suite this matters a lot. It cannot tell you whether the slinky's
bottom stayed put, whether the safe opens on 4-8-1, whether the 1998 page holds
together, or what the fps counter actually reads. Its commentary will be about
code quality while the real result sits rendering next to it — which is exactly
the way to look confidently wrong on camera.

For the coding suite it cannot tell you whether the slinky's bottom stayed put,
whether the safe opens on 4-8-1, or what the fps counter reads — and by the
argument above, it will quietly favor whichever answer *describes* its own
output most confidently. Two mitigations:

1. **Now:** the prompt requires it to say so — *"I'm reading source, not
   output"* — on any challenge whose deliverable is visual.
2. **Later (phase 3):** screenshot the rendered pages and send them to a
   multimodal judge. You now have the pages rendering in sandboxed iframes (as
   of `7a90b0b`), so this is a headless-browser step away. Note this is the
   *same* fix as the media forwarding above, applied to output rather than
   input, and it deserves the same priority — the evidence says an unsighted
   ranking on a visual task is worse than no ranking.

   One idea worth testing rather than assuming: a Remotion composition that
   embeds the model's HTML in an iframe would give a screenshot pipeline out of
   infrastructure you'd already have. Whether headless Chrome renders a
   `srcDoc` iframe reliably inside a Remotion still is **unverified** — try it
   on one file before designing around it.

---

## 8. UI surfaces

**Arena** (primary). The surface is split in two, and the split is the point —
the sidebar holds only what you touch *before* a review exists; everything the
judge said lives in a full-screen modal.

Sidebar rail:

- a "Review this round" button, enabled once every column has settled
- a **judge dropdown** (§3.1) and an "auto-review" checkbox
- the hook line, one line, italic — enough to say whether it's worth opening
- a **"View AI round review"** button once one exists

The modal:

- opens automatically when a review lands (on camera the extra click is dead air)
- leads with **one sentence saying what this is**: who judged, what they were
  shown, that the names were hidden, that the ranking is theirs and not the
  dashboard's. A viewer arriving mid-segment otherwise reads it as our verdict.
- body copy at 18–20px, hook line at display size, pointers and faceplants side
  by side on a wide screen. Sized for a television across a room, not for the
  operator's monitor — the first version put all of this at 11px in a 420px rail,
  which no viewer could read.
- the ranking collapsed behind a reveal until every run is scored
- later: the slideshow, paged with ← / →, full-bleed (phase 2)

**Challenge page**: past reviews for that challenge, so a rewatch or an edit can
find them.

**Public site**: only for sessions where every run published. Genuinely good
material for a viewer arriving from the video.

---

## 9. Failure modes and what happens on stream

Every one of these needs an answer that isn't "the screen is broken":

| Failure | Behavior |
|---|---|
| Judge call fails / times out | `status: failed`, error shown in the strip, Retry button. Segment continues. |
| JSON doesn't validate | Keep the raw text, render the sections, skip the deck. Log the raw response for prompt fixing. |
| A quote doesn't appear in the named response | Drop that highlight, mark it in `quoteChecks`. **Worth surfacing** — a judge that fabricates quotes is a finding, and a funny one. |
| Remotion render fails | Fall back to text sections. Never block on the deck. |
| Session has one completed run | Offer the review but warn — ranking one entrant is noise. |
| Runs still streaming | Button disabled; auto-review waits for the last column to settle. |

---

## 10. Build order

**Phase 1 — the judge, text only.** Schema (`SessionReview` + three columns +
`filterSnapshot` rule), the review route, blinding, quote verification, the four
sections in the Arena through `VerdictPanes`, ranking gated behind scoring,
auto-review checkbox, cost estimate. *This is independently useful and should be
run for several rounds before any Remotion work* — the judge prompt will need
iteration, and iterating it is much cheaper without a render pipeline attached.

**Phase 2 — the live deck. Built 2026-08-09, redesigned the same day**
(`src/app/review/[id]/`). In-app React slideshow: paper theme, one component per
slide type, arrow-key paging (← / → / space, Home / End, F for fullscreen), on
its own route, sized for a 1080p stream rather than the operator's monitor. No
new infrastructure, no spawn, no render step.

The first version met the schema and the constraints and skipped the part that
makes it worth putting on camera — it rendered as system-font text on a flat
cream background with plain rectangular bars, and read as a spreadsheet. The
redesign is §6.2; the record of what changed and why is
`docs/design/20260809_ROUND_REVIEW_DECK_REDESIGN_HANDOFF.md`.

Two things learned in the build:

- **The stat slides are ours, not the judge's.** `buildDeck()` guarantees
  `speed`, `spend` and `tokens` exist exactly once, in that order, after the
  title — the judge may omit or duplicate them, and the numbers come off the
  Run rows regardless (§2.2). Only the narrative slides keep its ordering,
  which is the part it is qualified to decide.
- **Charts follow the `dataviz` skill's validated palette.** Categorical slots 1
  and 2 (`#2a78d6` / `#eb6834`) against the paper: CVD separation ΔE 24.7,
  normal-vision ΔE 33.6. Orange lands just under the 3:1 contrast bar, which
  obligates visible labels — every bar is direct-labeled with its value, so the
  tokens split never rests on color alone. (The redesign's paper texture moved
  the effective surface from `#faf7f0` to `#f7f4ec` and orange from 2.99:1 to
  2.90:1 — still under the bar, so the rule is unchanged and the labels stay.)

The jump-to-quote button (§6.3) and live coding pages on a slide are still to
do; they are the reason the deck is in-app rather than rendered.

**Phase 3 — sight.** Live pages on a slide for the coding suite (§6.3); send
output images to multimodal judges on image challenges; screenshot rendered pages
for a text judge. The image-input part is nearly free and could arguably move
into phase 1.

**Phase 4 — post-production.** The Remotion `roundreview` project, rendering the
same JSON into an animated recap for the edited video. Plus the two ideas from
the earlier conversation that belong here: the hook line as a chapter title, and
a timestamped session event log as an edit list.

---

## 11. Open questions

1. **Per-model asides.** Should the sidekick get a line per *model*, not just per
   slide? Better for the back-and-forth, more output tokens, more to go wrong.
2. **Does the judge see the scores after the fact?** A second, cheaper call that
   reacts to your ranking — *"you scored B above D, here's why I disagree"* —
   might be the best television in the whole feature. It is also scope.
3. **Judge as a benchmarked entrant.** Once agreement data accumulates, the
   natural move is a `judging` benchmark where the challenge is *"review this
   round"* and the score is agreement with you. Fits the existing schema almost
   unchanged. Worth keeping the door open in the data model — it's the reason
   `judgeModel` is recorded per review rather than read back from config.
4. **Truncation policy.** What per-model cap keeps the input affordable without
   cutting the thing the judge should have quoted? Needs a real measurement on
   the coding suite, where answers are longest.
5. **Does the deck need the input media on a slide?** For clip and frame
   challenges, probably — the audience needs to see what was asked.

---

## 12. Cross-round review — one deck over several fan-outs (2026-08-14)

### 12.1 Why

The feature as built reviews **a session**. The thing worth reviewing is **a
challenge**. Those coincide only when every model you care about happened to be
run in one sitting, and they stop coinciding the moment a new model ships: the
round is three months old, three new entrants exist, and re-running the original
six only to get a comparable ranking costs six answers to learn two things.

Challenges are versioned and runs snapshot the version they answered, so the
information needed to say "these nine answers are answers to the same question"
was already in the database. This turns it into a checkbox.

### 12.2 The comparability rule, and why it is strict

Everything rests on one question: *is this earlier run an answer to the same
question?* Get it wrong and the deck ranks answers to two different tasks with
total confidence, which is worse than not having the feature. Two conditions,
both checked in `lib/reviewHistory.ts`, neither inferred:

1. **Same `challengeVersionId`.** Not "same challenge" — the version snapshot
   exists precisely because the live prompt drifts, and a run against v1.2 is not
   comparable to one against v2.0 however similar they look.
2. **Same input media.** On a vision or clip challenge the prompt is barely half
   the question. Two `ad-teardown` fan-outs on two different clips share a prompt,
   a version and nothing that matters. So the sorted set of `role: "input"`
   artifact URLs must match as well — which also means re-running the *same*
   frame later works, and that is the case worth supporting.

Measured against the real database this is doing work rather than decorating:
`translate-video-titles` offers five earlier answers and correctly withholds the
five from the previous prompt version; every `car-identification` and
`gameplay-autopsy` session offers nothing, because each ran its own frame.

Plus two rules that are bookkeeping rather than principle: one answer per model
(the newest), and models already in the current round are never duplicated by
their own history.

### 12.3 The window is relative, the record is absolute

The panel offers *last 30 days / 3 months / 6 months / last year / no cutoff*,
because the question a host is actually asking is "is this recent enough to still
be interesting", and a year from now "the last 90 days" is still the sentence
they meant. What is stored on the row is the **absolute** cutoff it resolved to
(`SessionReview.historySince`), because a review is read back months later in an
edit and "90 days" would mean something different every time it is read.

`GET /api/reviews/history` returns every comparable answer with **no** date
filter and the panel windows them client-side, so dragging the dropdown updates
the count with no round trip — and both sides call the same
`findComparableRuns()`, so the number shown before you spend money cannot
disagree with the entrants the judge reads.

### 12.4 The cap

`MAX_REVIEW_ENTRANTS = 12`. Two independent limits land on about the same number,
which is why it is one constant: the judge reads every answer in full (twelve at
`MAX_RESPONSE_CHARS` is already a six-figure-character prompt on the coding
suite), and the deck's charts and podium are legible on a stream to about twelve
rows and no further.

**The current round is never trimmed to fit.** Only history is, newest first. A
cap that silently dropped a model the host had just run would be a bug wearing a
limit's clothes.

### 12.5 The judge is not told which answers are old

Deliberate. The prompt and the input are identical *by construction* — that is
what §12.2 enforces — so an older answer is exactly as comparable as a fresh one,
while "this one is from six months ago" is a cue a judge would cheerfully read as
"this one is from a worse model". The dates go on the deck, where the audience
can see them, not into the ranking's inputs.

### 12.6 `entrantRunIds`, and why the deck stopped re-deriving

The deck used to rebuild the entrant list from `arenaSessionId` at render time.
That was fine while a review *was* a session and wrong the moment it wasn't, so
the review now records the run ids it covered, in order, and the deck reads those.

This also fixes a smaller pre-existing lie: a column that finished after a review
ran used to appear on that review's charts, having never been judged.

**Publishing.** `filterSnapshot()` gained a matching rule — every id in
`entrantRunIds` must itself be public. The old session rule is no longer
sufficient on its own, because a cross-round review's entrants can live outside
its session, and one reaching into an earlier private fan-out would otherwise
publish quotes from runs that were deliberately held back.

### 12.7 On screen

Title slide states it ("Includes 5 answers from earlier rounds of this same
challenge — same prompt, same input, different day"), the line-up and podium date
each historic entrant, and the modal's intro sentence splits the count. A chart
that silently mixes two sittings is precisely the sort of thing this dashboard
exists not to do — speed and cost in particular are properties of the week a
model was routed in.

---

## 13. The blank ranking slide, and four other empty ones (2026-08-14)

Reported from a recording: *"the slide for the ranking was included, but it was
blank."* Two causes were found and fixed; the second is the general one.

**The entrant label.** The judge prompt says, in the same breath, to write
"Entrant B" in prose and `"entrant": "B"` in the field. A model that carried the
first instruction into the second field was silently unresolvable, because
`validateReviewPayload` clipped that field at eight characters: `"Entrant B"`
became `"Entrant "`, which is no key in the blind map. The podium filtered every
row out and rendered an empty `<ol>` — a heading over blank paper. The quote
check failed the same way, dropping real quotes as unattributable.

`entrantLabel()` now accepts both forms. The prompt still asks for the bare
letter; this makes the other answer harmless rather than fatal, which is the
right split between a request and a contract.

**And the general fix: an empty slide must say why it is empty.** Every body that
could render nothing now renders a sentence instead — the podium with no
resolvable ranking, `watchout` with no points, `quote` whose quote
`verifyQuotes()` dropped. On camera, "the judge fabricated this quote, so it is
gone" is a finding; a blank sheet is a bug report.

**The sealed podium now states the number** ("Sealed — 4 answers still need the
host's score"). The gate itself is §2.6 and stays, but an unexplained gate reads
as a slide that failed to render, and gave the host no way to tell whether
unsealing was one score away or five.

### 13.1 Room on the sheet

The same pass answered "what happens when there are a lot of entrants", which
cross-round review made reachable in earnest.

- **`chartGeom(rows)`** steps the bar charts down in three tiers. Twelve rows at
  the tightest is 590px of the ~780px body box.
- **The podium goes to two columns past six**, rather than to a smaller type
  size: six rows at a readable size fits, twelve stacked at a size small enough
  to fit does not read across a room. Two independent lists rather than one
  two-column grid, because a grid shares row heights across columns and one
  wrapped note opens a matching hole opposite it.
- **The line-up goes to four columns past nine**, and `curatorSummary` is now
  clamped in every tier — it is our own copy with no length limit anywhere, and
  a paragraph-length one could push the grid off the sheet today.
- **`AutoFit`** is the backstop, and the one that matters. The body is a
  *centered* flex child under `overflow: hidden`, so content that is too tall is
  cropped at **both** ends: an overlong podium does not run off the bottom where
  the host would notice, it removes first place. AutoFit measures the content and
  scales it to fit, so nothing has to be predicted correctly.

Verified by screenshot at 7 and 12 entrants, which is also how the twelve-row
token chart was caught losing the "k" off its longest label — the value gutter
was being scaled proportionally with the type, and a label is glyphs *plus* a
fixed offset (`gutterFor()`).

---

## 14. Which endpoint the judge is reached on (2026-09-10)

### 14.1 Why

A review is the most expensive single call this app makes, and it is the one
call with no cheap retry: it reads *every* answer in the round, so re-running it
buys the whole round's input again. One `cybertruck-rally` review over seventeen
entrants billed **274,712 input and 33,453 output tokens against Opus 5 — $2.21
for one click.**

OpenRouter's Batch API bills the identical request at 50% and answers within 24
hours. For a review that is usually the right trade in a way it is not for a
run: nobody watches a judge think, and the deck is read hours or days later when
the round is edited. So **batch is the default**, and synchronous is the
exception.

### 14.2 The rule

`decideReviewTransport()` in `lib/roundReview.ts`. Two refusals first, then the
cost/clock test:

1. **Media on the request → sync, always.** The Batch API is text-only: it
   rejects every image, audio, video and file content part. A review that
   forwards the entrants' clip or frame to a sighted judge therefore cannot be
   batched at all. Falling back to synchronous is the right failure — the
   alternative is a blind judge on a perception challenge, which §7.1 exists to
   prevent. Because OpenRouter validates batches *asynchronously*, this has to
   be decided here; a bad request is not refused at submission, it turns up
   hours later as a failed batch.
2. **No `:batch` catalog row for the judge → sync.** That is OpenRouter saying
   the discount is not available for this model, so waiting a day buys nothing.
3. Otherwise: **sync only if it is 10:00–17:00 on the Eastern clock AND the
   round projects under $0.10.** Both, or it batches.

The window is read through the IANA zone `America/New_York`, not a fixed −05:00
"EST": the rule means "while somebody is at the desk", and that clock moves with
daylight saving. Verified at both ends of the year.

### 14.3 The projection, and why it is not the token ceiling

`Challenge.reviewMaxTokens` runs to 64,000 on some challenges and is deliberately
far larger than any deck needs (§ — an unused ceiling is free). Projecting
against it would put *every* review over the gate and make the sync branch dead
code.

So the projection is prompt tokens (chars ÷ 4) at standard prices, plus a fixed
**13,000 output tokens** — p75 of what 34 real completed reviews actually
produced (min 2,295, median 6,557, p75 13,088, max 33,453). p75 rather than the
median because the safe direction to be wrong in is *over*-estimating: overshoot
sends a borderline review to the batch endpoint and it lands tomorrow at half
price, undershoot spends full price now on something that was not cheap after
all.

What the rule actually selects, against real prices:

| round | judge | projects | verdict |
| --- | --- | --- | --- |
| cybertruck-rally, 17 entrants | Opus 5 | $1.70 | batch, at any hour |
| small round, 18k prompt | gemini-3.7-flash | $0.06 | **sync** inside working hours |
| same round at midnight | gemini-3.7-flash | $0.06 | batch |
| 200k prompt | gemini-3.7-flash | $0.20 | batch |

A judge with no catalog price at all is treated as expensive, not free — an
unpriced row is usually a manual or `script/…` model, and guessing "cheap" would
spend full price on the strength of a missing number.

### 14.4 What batching costs: the review becomes asynchronous

This is the real change, and it is not small. A batched review is `status:
"queued"` with a `batchId`, and the deck does not exist yet.

- Every reader of a review already selects on `"completed"`, so a queued review
  is inert everywhere — the panel, `/review/[id]` (which 404s it), the deck.
  That is the same reasoning that gave `Run` its own `"queued"` status.
- **Collection happens wherever someone asks next.** `GET /api/reviews` checks
  the batch before answering, so the Arena panel's poll lands the deck on its
  own; `pnpm batch-poll` sweeps reviews alongside columns for the ones fired and
  walked away from. Both are idempotent.
- **`finishReview()` is shared by both paths.** Deliberately: the salvage rules
  (§13) and quote verification (§5.2) are the difference between a deck and a
  lost round, and two copies would mean a batched review is judged under
  different rules than a live one.
- **`blinded` is rebuilt at settle time from `entrantRunIds`,** not re-derived
  from the session — the same rule as §12.6 and for a sharper reason. A column
  that lands *after* submission is not in that list and must not be: the judge
  never read it, and verifying a quote against an answer the judge never saw
  would turn a real fabrication into a pass.

### 14.5 Auto-review, batched

`autoReview` still fires once a fan-out settles, and now usually queues rather
than answering. That is the intended consequence — an armed auto-review on an
overnight batch plan is exactly the case where a day's wait costs nothing — but
it does mean an armed round finished at 2 a.m. has no deck at 2:05 a.m.

### 14.6 Not batched, and no plans to be

The **sync path when media is forwarded** (14.2 rule 1). Roughly a third of
recorded reviews are `input-seen`; every one of those stays full price. There is
no way around it short of OpenRouter accepting media in batches.

## 15. Run now, and every review a round has had (2026-10-26)

### 15.1 Run now

§14's rule batches any review that projects over `SYNC_COST_CEILING_USD`. With Opus 5.5 as judge, a three-model coding round projects above $0.10, so it batched, and on 2026-10-26 Opus batches sat for 7+ hours while a video was being recorded. The panel has a "Run now at full price" checkbox (remembered in `localStorage` under `arena-review-run-now`) that sends `transport: "sync"` with the POST; `decideReviewTransport` honors `requested` before its own rule. `transport: "batch"` forces the batch endpoint when the judge has one. Media still forces sync either way.

### 15.2 Past reviews

The rail shows the newest review for a round. Focused reviews (see `lib/reviewFocus.ts`) and re-runs leave several per round, each over a different set of models. `GET /api/reviews?arenaSessionId=…&all=1` lists all of them newest first, with status, judge, effort, cost, history count and the models judged (resolved from `entrantRunIds`). The panel renders it as "Past reviews (n)", each completed one linking to `/review/<id>`.

## 16. Reviews for a list of rounds from the terminal (2026-10-27)

The body of `POST /api/reviews` now lives in `lib/fireReview.ts` as `fireReview(body) → { status, body }`; the route is a wrapper. `pnpm review-rounds review-plans/<plan>.json` calls it directly, with no dev server, the way `batch-run` calls `executeRun()`.

A plan names `rounds` (session ids), `focusModels`, optional `judgeModel` / `reasoningEffort`, and `transport` (`"batch"`, `"sync"`, or omitted for §14's rule). Review ids it fires go into the gitignored ledger `data/review-runs/<plan>.json`; running the plan again fires only rounds with no review from that plan, or whose last one failed.

- A round where a focus model has a run that is `queued`, `running` or `pending` is held back, since the deck would leave that model out. `--force` fires anyway.
- `--dry-run` prints, per round, how many focus models have an answer in it and which have none there (`fireReview` still searches earlier rounds of the same version for those).
- `--status` collects queued decks (`collectQueuedReview`) and prints per round: status, judge, transport, cost, hook line, models judged, the deck link `/review/<id>` and the arena link.
- `--rerun-queued-sync` fires a sync review on every round whose review from the plan is still queued. The queued one is left alone: it is paid for, still lands, and shows under "Past reviews"; the sync one is newer, so the panel shows it. `--sync` fires everything sync from the start.


## 17. Entrant lists in prose (2026-10-27)

`unblindProse` matched only "Entrant B", so a judge's "Entrants B, C, F" or "only Entrants D and E" reached the deck with the letters intact (stadium review, 2026-10-27). It now also replaces lists that follow "Entrant"/"Entrants" (commas, "and", "or", "&", with or without a repeated "Entrant"), keeping the judge's separators, and only when every letter in the list resolves. A bare letter with no "Entrant" before its list is still left alone. The judge prompt now asks for "Entrant A, Entrant D and Entrant E" rather than the plural. The fix is applied at render time, so existing decks show model names without re-running.
