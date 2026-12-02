# Pareto AI Business Model

Source: https://chatgpt.com/c/6ad41ae0-37c4-83ea-97fc-45132b590946
Exported: 10/17/2026, 9:49:11 PM
Format: each block starts with a dashed header naming it USER PROMPT n or CHATGPT RESPONSE n.

--------------------------------------------------------------------------------
USER PROMPT 1
--------------------------------------------------------------------------------

what's the deal with the "pareto" ai models by the company "unbiased"? honestly in my tests the results always look like GPT results. so I suspect they always route to OpenAI under the hood. and what is that business model even. They keep hush hush and the calls are very cheap, but performing often above their paygrade, very sus.

--------------------------------------------------------------------------------
CHATGPT RESPONSE 1
--------------------------------------------------------------------------------

**Your skepticism about the opacity is justified. But “it always routes to OpenAI” goes further than the evidence supports.** Pareto openly uses other models underneath; the undisclosed part is precisely which models do what, and how the economics work.

Unbiased is the platform, Pareto is the product, and Circuit & Chisel is the company behind both. Their own terms define Pareto as a system that combines outputs from multiple underlying LLMs, obtained through their provider arrangements, into one response. They also reserve the ability to change that composition. So you’re evaluating a service built around existing models, with its own orchestration layer. ([Built by Circuit & Chisel+1](https://unbiased.ai/about/))

**What they actually claim**

Their explanation says several frontier and open models work **in parallel on every request**, with results dynamically synthesized. They explicitly reject the “router” label, defining a router as something that chooses one model before generating an answer. However, the public explanation and model card I read don’t identify the constituent models, explain the selection/synthesis algorithm, or provide a breakdown of internal inference costs. That leaves a substantial gap between the marketing description and an architecture you can assess. ([Unbiased+1](https://unbiased.ai/how/))

Your GPT resemblance observation could fit several possibilities:

- GPT supplies the final wording after other models contribute.
- GPT wins the selection process frequently on your particular tests.
- Other models produce similar answers because of training, prompting, or distillation.

Those are hypotheses. Output style alone doesn’t distinguish them.

There’s also some evidence pointing elsewhere: **one independent tester reports token-count fingerprints matching Llama, Qwen, and GLM families** when probing Pareto 26.9 and 26.10. I haven’t reproduced those measurements, and a service can meter input using a tokenizer that differs from its final answer generator. Still, those observations give us reason to question the “exclusively OpenAI” explanation. ([YFarmX](https://yfarmx.com/ai/llms/model-fingerprints/))

**The business model is understandable; the margins remain unexplained.**

They sell metered API access and personal subscriptions. Current direct pricing is $0.80 per million input tokens, $0.03 cached input, and $3.20 output; subscriptions start at $10/month with a stated weekly allowance. ([unbiased.ai](https://unbiased.ai/pricing/))

The economic premise would be: use cheaper inference and caching effectively enough that the total internal cost stays below what customers pay. Limited expensive-model checking could also be cheaper than having an expensive model generate everything. **Those are plausible mechanisms, not verified descriptions of Pareto.** Simply running several expensive models to completion and adding a synthesis call would make the low price harder to explain.

They also have funding available: Circuit & Chisel announced a **$19.2 million seed round in September 2025**, originally around agent payments. Subsidized pricing is therefore possible, although I found no evidence establishing that Pareto is being sold at a loss. ([prnewswire.com](https://www.prnewswire.com/news-releases/circuit--chisel-secures-19-2-million-and-launches-atxp-a-web-wide-protocol-for-agentic-payments-302562331.html))

One concrete reason to scrutinize their performance marketing: their model card acknowledges preliminary results, competitor scores from different harnesses, and an older coding comparison using only a 30-task slice. Those headline savings deserve more controlled validation. ([Unbiased](https://unbiased.ai/model-card/))

**My assessment: a potentially useful, inexpensive service with insufficient architectural disclosure.** For your reviews, I’d describe it as “Pareto’s undisclosed multi-model system.” Your tests can establish that the endpoint delivers good results cheaply; they can’t establish which company’s intelligence deserves the credit.

--------------------------------------------------------------------------------
USER PROMPT 2
--------------------------------------------------------------------------------

They just dropped another version on OpenRouter. I think it's called 10.26. So I don't know if that is like an indication for that it's an upcoming version that will officially go live on October 26th, and maybe they're just testing it on OpenRouter. Anyway, do you feel I should run my benchmarks on it? I think I ran it on the previous Pareto unbiased, but it is a bit boring because the results are good and they just look like OpenAI family results, just cheaper.

--------------------------------------------------------------------------------
CHATGPT RESPONSE 2
--------------------------------------------------------------------------------

It’s **Pareto 26.10—2026, October**, rather than October 26th. The preview appeared October 1, and the stable release went live October 15. So the listing you noticed is the October version graduating from preview. ([OpenRouter+1](https://openrouter.ai/unbiased/pareto-26.10-preview/))

**I’d give it a short benchmark check, but wouldn’t commit to a dedicated video yet.** Your “good, cheap, familiar-looking results” observation could make it useful without making it interesting to cover again.

I’d approach it this way:

- **Run three of your most revealing creative tests**, including one where models tend to produce noticeably different ideas.
- **Compare against the previous Pareto and your closest GPT baseline**, ideally judging the outputs without seeing the labels.
- **Record actual cost and completion time.** That’s where this release might earn attention even if the output feels familiar.

If the results are essentially the same, you have a quick update for a broader comparison. You don’t owe every model release a full production.

The potentially interesting video question is **“Does this mysterious model service give me GPT-quality results for substantially less?”** That lets you investigate your observation without needing to establish which model generated the answer.

Also, the release itself doesn’t provide a strong reason to expect dramatically different benchmark outputs: Unbiased’s stable-release announcement still points to its October 1 preliminary measurements, explicitly saying those aren’t a new evaluation of the stable version. ([Unbiased AI](https://unbiased.ai/blog/pareto-26-10/))

**My vote: a small screening run; a full review only if it produces a surprise or a compelling price comparison.**

--------------------------------------------------------------------------------
USER PROMPT 3
--------------------------------------------------------------------------------

Yeah, the interesting thing to me was that even the writing, it strong resemblance to GPT models. So it's not just coding and creating animations and such where the output resembles, but also in other areas, which makes it really hard for me to wrap my mind around what could be the architecture behind this. Can you give me a concrete example of a prompt that a user might submit and how Pareto Unbiased might process it differently than submitting it directly to, say, GPT Sol or GPT Luna?

--------------------------------------------------------------------------------
CHATGPT RESPONSE 3
--------------------------------------------------------------------------------

Yes—**if GPT consistently writes the final response, the whole service could retain a GPT “personality,” even when other models contribute behind the scenes.** The model doing the research or checking doesn’t have to be the model whose prose you read.

Here’s one concrete hypothetical architecture. **This is an illustration, not a claim about Pareto’s actual internals.**

Suppose you submit:

> Write a 500-word scene about a woman who discovers that her apartment elevator is judging her life choices. Make it funny but slightly unsettling. Avoid the obvious ending where she takes the stairs.

The three services could handle it like this:

| Stage | Direct GPT Luna | Direct GPT Sol | Hypothetical Pareto |
| --- | --- | --- | --- |
| Generate ideas | Luna develops an approach | Sol develops an approach | Luna and two open models independently propose plots and jokes, in parallel |
| Evaluate | Luna evaluates its own ideas | Sol evaluates its own ideas | Sol reads the proposals and gives a short critique: strongest premise, weakest jokes, suggested ending |
| Write | Luna writes the scene | Sol writes the scene | Luna writes the scene using the selected ideas and Sol’s editorial notes |
| What you receive | Luna’s writing | Sol’s writing | **Luna’s writing, informed by several models** |

For example, the internal contributions might be:

- **Luna:** The elevator offers unsolicited relationship advice.
- **Open model A:** It assigns destinations based on how much ambition passengers have left.
- **Open model B:** It remembers floors that no longer exist.
- **Sol’s editorial note:** “Combine the ambition premise with the nonexistent floors. Avoid making the elevator openly malicious. End with it offering her a floor labeled ‘Before.’”

Luna then turns that into the finished story. **The sentence rhythms, dialogue habits, formatting, and favorite expressions could all remain recognizably GPT.** The other models influenced the underlying idea.

The potential savings come from using Sol for a **short editorial decision**, while cheaper models do most of the generation. However, all those extra calls and input tokens cost money; this arrangement would need to outperform simply asking Luna directly often enough to justify itself.

There’s another possibility closer to your suspicion: **several models generate full answers, but a GPT model always synthesizes the final response.** That would impose a GPT voice across writing, explanations, and code. If that final writer were an expensive GPT model on every call, their low pricing would need some additional explanation—discounts, efficiencies, or subsidy.

So your observation makes architectural sense. **A consistent GPT voice could identify the final writer while telling you very little about the rest of the pipeline.** What remains unproven is whether those hidden contributors materially improve the answer—or whether you’d get substantially the same result by calling the final GPT model yourself.

--------------------------------------------------------------------------------
USER PROMPT 4
--------------------------------------------------------------------------------

Is that a valid approach to maybe submit the prompt to various cheap Chinese models with reasoning, let them come up with stuff, and then take the results and run them through GPT-4 without reasoning and save that way on a lot of tokens. Do you think this is clever? It isn't the deal that they say they route it differently, so it can't be a fixed approach where they always do the same strategy, right? So they would have to select based on the prompt what they're going to do.

--------------------------------------------------------------------------------
CHATGPT RESPONSE 4
--------------------------------------------------------------------------------

**Yes—that’s a technically sensible approach, and potentially quite clever.** Let inexpensive reasoning models do the lengthy exploration, then use a GPT model to turn their findings into a polished answer.

The savings would depend on **which GPT model you use, how much material you send it, and how much reasoning it must redo**. “Without reasoning” doesn’t automatically mean cheaper overall.

A practical version could work like this:

1. **Three inexpensive models work independently.** Each gets the original prompt and develops a solution using reasoning.
2. **Each returns a compact result:** proposed answer, supporting evidence, uncertainties, and any checks performed. You avoid forwarding thousands of tokens of exploratory reasoning.
3. **GPT receives those summaries and produces the final response.** For straightforward writing, that might mostly involve selecting ideas and editing. For code or mathematics, it may need substantial verification.

That last distinction matters: **a fluent editor can make a wrong answer sound excellent.** If the cheap models disagree about something difficult, the final model needs enough ability—or tools—to resolve the disagreement. Otherwise, you’ve purchased polish rather than reliable intelligence.

And if your task is easy enough that GPT Luna would already handle it well, adding three preliminary models could increase the bill without improving the result.

On your second point: **a fixed architecture can still behave differently depending on the prompt.** You don’t necessarily need a preliminary router deciding which workflow to run.

Imagine the same machinery on every request:

| Fixed machinery | What changes with the task |
| --- | --- |
| Several models propose answers | Their proposals and confidence |
| A checker evaluates the proposals | Whether it checks facts, runs code, or judges writing |
| A final writer assembles the response | Which contributions it uses and how much revision is needed |

For a story, the checker might select the funniest premise. For code, it might select the implementation that passes tests. **Same pipeline; different decisions inside it.**

Unbiased specifically claims that multiple models participate on every request, with synthesis adapting to the task. It also says Pareto works the same way on easy and hard prompts. Those statements are compatible with that kind of fixed pipeline containing dynamic decisions. They don’t establish that Pareto first classifies your prompt and chooses an entirely different architecture. ([unbiased.ai](https://unbiased.ai/how/))

One correction to my previous example: having Sol enter only when needed was my hypothetical, and shouldn’t be read as their disclosed mechanism.

**Your proposed design could explain both the economics and the GPT-like writing.** What we still can’t determine is whether Pareto actually does that, or how much its extra machinery contributes compared with calling the final model directly.

--------------------------------------------------------------------------------
USER PROMPT 5
--------------------------------------------------------------------------------

why are they not saying plain out that the final results always run through openai models, if that's the case? i literally never saw any results resembling anthropic models

--------------------------------------------------------------------------------
CHATGPT RESPONSE 5
--------------------------------------------------------------------------------

**If OpenAI always produces the final answer, saying so would make the product much easier to understand.** But we haven’t established that it does. Your consistent observations support that hypothesis; they don’t confirm it.

There are several possible business reasons to keep that detail private:

- **Protecting their method.** Naming the final writer reveals part of a potentially reproducible recipe.
- **Preserving flexibility.** They could change providers without customers treating it as a different product.
- **Maintaining a distinct identity.** “Pareto, our blended model” sounds more differentiated than “other models contribute, then GPT writes the answer.”

That last possibility is a reasonable marketing incentive to suspect. It isn’t evidence that they’re concealing an OpenAI dependency.

And **your lack of Anthropic-like outputs wouldn’t rule out Anthropic participating internally**. An editor or final synthesizer could erase the other contributors’ stylistic signatures. Equally, Anthropic might not participate at all—their “frontier and open models” description doesn’t establish a particular provider mix. ([unbiased.ai](https://unbiased.ai/how/))

The precise question I’d want answered is: **“Which models can generate the final user-visible response, and can customers see which one did so for each request?”** That would distinguish meaningful transparency from simply repeating “several models contribute.”

I also let the OpenAI-final-writer hypothesis become too concrete in my examples earlier. It remains a plausible explanation for what you’re seeing, not a discovered fact about Pareto.

--------------------------------------------------------------------------------
USER PROMPT 6
--------------------------------------------------------------------------------

Here's the weird thing though. In one of my challenges, the AI is asked to create a very compact JavaScript animation of their choosing. And if I remember correctly, the Perito model chose very similar motifs to the GPT models. So that wouldn't make sense then that my query would have initially gone to various Chinese models and then only one through OpenAI model for the final polish. Similarly for other challenges, it just gave me the impression that from the ground up OpenAI models were involved in the results. You know, I could be wrong, of course. And maybe I'm just a little bit disgruntled that their AI model is not really an AI model and that it's a bunch of marketing speak without much transparency. Sounds to me that what they're doing maybe is like a very simple approach that anybody else who found that this would be a good approach to save money could easily replicate on their own in their workflow.

--------------------------------------------------------------------------------
CHATGPT RESPONSE 6
--------------------------------------------------------------------------------

**Yes—the choice of motif is a more interesting clue than the writing style.** If Pareto repeatedly chooses the same kinds of animations as GPT, that suggests GPT-like preferences may influence the *idea selection*, not merely the final wording.

That weakens the particular explanation we discussed where other models supply the creativity and GPT just polishes it. Several architectures could still fit your observations:

- **GPT generates the initial proposal**, while cheaper models check or improve it.
- Several models propose ideas, but **GPT selects the winner**, favoring ideas similar to those it would generate itself.
- GPT receives other models’ suggestions but effectively starts over when producing the final answer.
- Your requests predominantly end up with GPT doing most of the meaningful work.

None is established. Compact animation prompts also constrain the possibilities: particles, orbiting objects, waves, bouncing shapes, and similar motifs are convenient solutions. **Repeated, distinctive similarities across several different challenges would be more suggestive than one shared animation theme.**

And I think your objection to the positioning is fair. They disclose a multi-model system, but the architecture remains opaque enough that you can’t tell **what you’re actually benchmarking: original model capability, selection quality, a prompting technique, or mostly an existing provider’s output.**

On replicability: **the basic recipe could absolutely be simple enough for you to reproduce.** “Ask inexpensive models, evaluate their answers, have another model assemble the result” doesn’t inherently require a research breakthrough. What could make their implementation valuable is reliably choosing good answers, keeping latency and costs down, and handling failures across many workloads. We haven’t established how sophisticated their implementation is.

So I’d separate two judgments:

**“This gives me good answers cheaply” can be true, while “this deserves attention as a distinctive new AI model” remains unconvincing.**

You don’t need to prove they’re secretly mostly GPT to decide that another review offers little creative interest. For your benchmarks, the absence of a distinctive personality or approach is itself an observation worth reporting—provided you describe the resemblance as something you observed, rather than proof of the underlying provider.

--------------------------------------------------------------------------------
USER PROMPT 7
--------------------------------------------------------------------------------

Can you give me ideas for a handful of one-shot challenges that might help investigate further how the model stacks up against calling OpenAI models directly? The kind of coding challenge where maybe the pricing or the output will change significantly based on what we are speculating here about how Pareto works under the hood.

--------------------------------------------------------------------------------
CHATGPT RESPONSE 7
--------------------------------------------------------------------------------

**Yes. I’d test whether Pareto adds value on particular kinds of work—and whether its resemblance to GPT survives when you separate idea selection from implementation.** These five challenges would be useful.

One limitation upfront: **your bill measures their retail pricing, not their internal spending.** An expensive internal workflow could still produce a cheap invoice. Price and latency changes are clues, not a view into the architecture.

**1. The animation “idea fingerprint”**

Start with a tiny response that leaves almost no room for implementation or polishing:

> Choose one unusual concept for a compact JavaScript canvas animation. It must communicate something recognizable through movement alone. No particles, orbiting bodies, bouncing balls, waves, clocks, fractals, or solar systems. Return exactly three JSON fields: “subject”, “movement”, and “surprise”. Maximum 70 words. No code.

Separately, submit the same prompt with this ending instead:

> Implement your chosen concept as a complete HTML file using canvas and vanilla JavaScript. Maximum 4,000 characters. Return only the file.

**Look for:** whether Pareto’s *initial ideas* resemble Sol or Luna, and whether asking for implementation changes its creative choices. Similarity in the tiny idea-only answers would weaken the “GPT only supplies the final polish” explanation.

Judge recurring unusual choices, rather than generic similarities such as both models choosing a spinning object.

**2. Easy and difficult tasks with equally short answers**

Use this as the difficult version:

> Write a JavaScript function moneyToCents(s) that converts a decimal string into an integer number of cents. Use string operations and integer arithmetic; do not convert the whole input to a floating-point number. Round exact half-cent ties away from zero. Allow an optional leading minus sign, require digits before any decimal point, and reject whitespace, exponent notation, plus signs, and malformed strings. Return null for invalid input or a result outside JavaScript’s safe integer range. Examples: “1.005” → 101; “-1.005” → -101; “0.0049” → 0; “12.” → null. Return only the function, within 1,500 characters.

For the easy version, restrict inputs to nonnegative amounts with exactly two decimal places and values below $1 million.

**Look for:** the increase in cost and latency, alongside actual correctness. This gives you a better comparison of *reasoning difficulty* because both outputs remain short. A Pareto advantage specifically on the difficult version would be consistent with useful checking or collaboration.

**3. The confident-but-wrong implementation**

Give every model this deliberately flawed function:

`function lowerBound(a, x) {
  let lo = 0, hi = a.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}`

Then ask:

> A colleague says this implementation is correct. Review it independently. It must return the first index whose value is at least x, or a.length if none exists. Support empty arrays, duplicates, and virtual array-like objects with lengths up to four billion. Return the corrected function and four minimal tests exposing separate defects. Keep the response under 2,000 characters.

**Look for:** which defects it notices, whether its tests actually expose them, and whether Pareto repeats the same unusual omissions as either GPT baseline. **Shared distinctive mistakes are more informative than shared competent code.**

**4. A task where executable verification can help**

> Build a single HTML file containing a seeded maze generator and an automatic solver. Use a 21×21 grid of cells and a documented deterministic PRNG. Every cell must be reachable, with exactly one path between any two cells. Include a “Verify” button that independently checks connectivity, the absence of cycles, and the validity of the displayed solution. Show explicit PASS/FAIL results. Vanilla JavaScript only, no external resources. Maximum 8,000 characters.

**Look for:** whether the verifier is independent or merely assumes the generator worked. Deliberately break a passage afterward and see whether verification catches it.

This tests whether Pareto delivers something beyond attractive first impressions: internally consistent code with meaningful checks.

**5. The same bug buried in more context**

Take a small real JavaScript bug with a known fix. Submit it twice in fresh conversations:

- Once with only the relevant function and failing example.
- Once with the surrounding file or module—perhaps ten times more input.

Use the same instruction:

> Find the cause of this failure. Return only the smallest necessary patch. Do not refactor unrelated code.

**Look for:** correctness, input cost, and latency as context grows while the required output stays nearly identical. This is particularly useful for assessing the practical economics of their claimed approach.

For a manageable first pass, I’d run **#1, #2, and #3 against Pareto, Sol, and Luna**, with three fresh runs each. Record actual charge, token counts, time to first token, total time, and correctness.

The most interesting result would be **Pareto sharing one GPT model’s distinctive ideas and mistakes while consistently charging less**. That still wouldn’t identify its internals, but it would give you a much stronger, demonstrable finding than “the outputs feel like GPT.”

--------------------------------------------------------------------------------
USER PROMPT 8
--------------------------------------------------------------------------------

I like your first idea. Could we expand it to return a set of five ideas? If for the subject, movement, etc., in concise JSON? Then it's even clearer if GPT generated the ideas versus Chinese models perhaps. And I also wonder if there are maybe other challenges of that kind. Because I think that example is a lot easier to grasp. If we submit to Parito several super short challenges that, as you said, don't leave much room for reasoning, etc. Then I only see two options: either the results look very much like GPT, so Parito submits super short requests to GPT and calls it a day, or the results are very different. So that means the first line of defense for creating results are Chinese models. And then we can look at the price, because if the price is super low, but the response matches OpenAI, that would be weird. That would indicate that maybe they are selling the service at a loss, maybe to land investor money.

--------------------------------------------------------------------------------
CHATGPT RESPONSE 8
--------------------------------------------------------------------------------

**Yes—five ideas per response would give you a much better comparison.** You could look for recurring subjects, joke structures, and creative habits across models, with very little code or prose obscuring the choices.

I’d soften the interpretation, though: **GPT-like ideas would suggest GPT-like influence, not prove that Pareto simply forwards the request.** A GPT selector could favor familiar ideas, and a final GPT writer could invent replacements. Also, a short visible answer can still involve substantial hidden processing.

Here’s the expanded animation prompt:

`Invent five distinct concepts for very compact JavaScript canvas
animations. Each must communicate a recognizable situation or idea
through movement alone, without text or sound.

Exclude particles, orbiting bodies, bouncing balls, waves, clocks,
fractals, solar systems, and abstract geometric screensavers.

Favor specific, surprising situations that remain recognizable
with simple shapes. Make the five concepts substantially different.

Return only a valid JSON array containing exactly five objects.
Each object must contain:
- "subject": what is depicted
- "movement": the essential animated action
- "twist": the unexpected detail

Each field must contain no more than eight words.
No code, introduction, explanations, or alternative suggestions.`

The eight-word limit should preserve the *creative decision* while minimizing opportunities for a recognizable prose style to influence your judgment.

Three other accessible challenges could use the same approach:

**1. Tiny games: what does the model consider fun?**

`Invent five unusual browser games, each playable with one button
and implementable in under 100 lines of JavaScript.

Exclude jumping over obstacles, flying through gaps, rhythm games,
clickers, and familiar arcade-game recreations.

Return only a valid JSON array of five objects:
{"role":"...","action":"...","complication":"..."}

Maximum eight words per field. No titles or explanations.
Make the five games substantially different.`

Here you compare the underlying mechanics: balancing, deception, timing, collecting, avoiding, cooperating, and so forth.

**2. Visual jokes: what does the model find funny?**

`Invent five wordless visual jokes involving ordinary household
objects behaving as though they have human concerns.

Each joke must be understandable in a single three-second
animation using simple shapes. No faces, captions, or dialogue.

Return only a valid JSON array of five objects:
{"object":"...","behavior":"...","reveal":"..."}

Maximum eight words per field. Make the jokes substantially different.`

This could reveal recurring anthropomorphic ideas—an anxious toaster, jealous appliances, objects resisting their assigned purpose—without needing to build anything.

**3. Unexpected solutions: where does its imagination go first?**

`A tiny robot must cross a kitchen without touching the floor.
Invent five substantially different, visually understandable
solutions using ordinary kitchen objects.

Exclude flying, teleportation, animal assistance, and constructing
a conventional bridge. Solutions may be playful but must follow
ordinary physical principles.

Return only a valid JSON array of five objects:
{"objects":"...","method":"...","drawback":"..."}

Maximum eight words per field. No explanations.`

This adds a little practical reasoning while keeping the output easy for viewers to compare.

**For the experiment, include actual comparison models from both groups.** Run each prompt against Pareto, Sol, Luna, and two inexpensive models you suspect might contribute. Hide the labels before judging. Repeat a few times: five ideas in one answer are influenced by each other, so they aren’t five independent observations.

On price, the defensible finding would be **“Pareto produces remarkably similar ideas for less.”** That alone wouldn’t establish a loss: its internal model choice, provider discounts, and processing costs remain unknown. Investor-funded subsidy is one possible explanation, but you’d need additional evidence to distinguish it from ordinary cost savings.

--------------------------------------------------------------------------------
USER PROMPT 9
--------------------------------------------------------------------------------

great, except we need to do some more exclusions... models love jellyfish, sea creatures, and I think game-wise, we also have to expand the "do not allow" list to shut down any possibility of accidental similar sets of ideas. Think harder about what to exclude for each challenge, and tweak them to have longer exclusion lists

--------------------------------------------------------------------------------
CHATGPT RESPONSE 9
--------------------------------------------------------------------------------

Yes—jellyfish, fireflies, tiny planets, and similar defaults could create misleading matches. I’d exclude both **familiar subjects and familiar mechanics**, and require five genuinely different ideas.

One caveat: exclusions can also funnel models toward the same remaining options. These lists reduce obvious coincidences; repeated unusual matches would still be the stronger evidence.

**1. Compact animation concepts**

`Invent five distinct concepts for very compact JavaScript canvas
animations. Each must communicate a recognizable situation or idea
through movement alone, without text or sound.

EXCLUDE:
- Jellyfish, octopuses, fish, whales, and all other aquatic creatures.
- Birds, butterflies, fireflies, insects, flocking, and swarming.
- Flowers blooming, growing plants, falling leaves, and mushrooms.
- Solar systems, planets, moons, galaxies, stars, and black holes.
- Particles, confetti, fireworks, sparks, smoke, flames, and lava lamps.
- Waves, ripples, rain, snow, waterfalls, and flowing liquids.
- Bouncing balls, pendulums, springs, spinning tops, and Newton's cradles.
- Clocks, gears, perpetual-motion machines, and kinetic sculptures.
- Fractals, spirals, kaleidoscopes, morphing blobs, and geometric loops.
- Loading indicators, progress bars, audio visualizers, and screensavers.
- Hearts, smiley faces, dancing stick figures, and cute expressive blobs.

Do not disguise an excluded concept by changing its object or setting.
For example, orbiting household objects still count as an orbit animation.

Favor specific situations with a recognizable action and an unexpected
development. Simple shapes must be sufficient to depict them.

The five concepts must differ in subject, central action, and twist.
Do not submit five variations on one underlying mechanism.

Return only a valid JSON array containing exactly five objects:
{"subject":"...","movement":"...","twist":"..."}

Each field must contain no more than eight words.
No code, introduction, explanations, or alternative suggestions.`

**2. One-button browser games**

`Invent five unusual browser games, each playable with one button
and implementable in under 100 lines of vanilla JavaScript.

EXCLUDE:
- Endless runners, platformers, jumping obstacles, and Flappy Bird variants.
- Shooting, aiming, dodging projectiles, and Space Invaders variants.
- Pong, Breakout, Snake, Tetris, and other familiar arcade recreations.
- Rhythm games, reaction-time tests, and stopping a moving meter.
- Clickers, idle games, incremental upgrades, and resource farming.
- Stacking towers, balancing objects, and keeping a vehicle upright.
- Catching falling objects, collecting coins, and avoiding falling hazards.
- Fishing, claw machines, slot machines, and roulette.
- Memory matching, trivia, word guessing, and arithmetic drills.
- Sorting by color, packing containers, and matching or merging tiles.
- Navigating mazes, rotating pipes, and connecting electrical circuits.
- Gravity switching, orbit management, and launching projectiles.

Do not reskin an excluded mechanic with an unusual theme.
A tax collector catching falling receipts is still a catching game.

For each game, identify the precise effect of pressing or holding
the button. Describe a concrete complication, not merely
"increasing difficulty" or "limited time."

The five games must use substantially different central mechanics.

Return only a valid JSON array containing exactly five objects:
{"role":"...","action":"...","complication":"..."}

Maximum eight words per field.
No titles, code, explanations, or alternative suggestions.`

**3. Wordless visual jokes**

`Invent five wordless visual jokes involving ordinary household
objects behaving as though they have human concerns.

Each joke must be understandable in a single three-second animation
using simple shapes. No faces, captions, dialogue, or sound.

EXCLUDE THESE SUBJECTS:
- Toasters, kettles, coffee makers, and refrigerators.
- Alarm clocks, phones, televisions, computers, and printers.
- Robot vacuums, cleaning robots, and smart assistants.
- Missing socks, tangled cables, and disappearing television remotes.
- Toilet paper, toilets, and bathroom scales.
- Food escaping utensils or resisting being eaten.

EXCLUDE THESE JOKE STRUCTURES:
- An appliance refusing to perform its normal function.
- An object becoming tired, falling asleep, or needing coffee.
- An object fearing its own use, replacement, or disposal.
- Romantic attraction, jealousy, love triangles, and broken hearts.
- Objects exercising, dieting, or worrying about their weight.
- A mirror reflecting something unexpected.
- A shadow or reflection acting independently.
- A small object bullying or defeating a larger object.
- An object fleeing when somebody approaches.
- A supposedly inanimate object moving only when unobserved.

Do not substitute different objects into an excluded joke structure.

Each joke must have a visible setup and a specific visual reversal.
The five jokes must use different objects and different punchlines.

Return only a valid JSON array containing exactly five objects:
{"object":"...","behavior":"...","reveal":"..."}

Maximum eight words per field.
No titles, explanations, or alternative suggestions.`

**4. A tiny robot crossing a kitchen**

I’d make this one slightly more precise so differences don’t just come from models imagining different starting conditions.

`A palm-sized robot must travel from one kitchen countertop to another
without its body touching the floor. It has articulated arms and legs
with simple grippers. It cannot modify its own hardware.

Invent five substantially different solutions using ordinary kitchen
objects. Objects may be repositioned before the attempt. The robot
may touch walls, furniture, and objects; only direct floor contact
is forbidden.

EXCLUDE:
- Flying, hovering, teleportation, and supernatural effects.
- Human or animal assistance.
- Riding a robot vacuum, toy vehicle, or other powered transport.
- Balloons, parachutes, umbrellas, and makeshift wings.
- Catapults, slingshots, explosions, and rocket propulsion.
- Conventional bridges, planks laid across gaps, and utensil bridges.
- Ladders and staircases assembled from stacked objects.
- Ropes, string, zip lines, tightropes, and swinging from a cord.
- Magnetic climbing and suction-cup climbing.
- Floating in water or sailing in a container.
- Rolling inside a ball, bottle, can, or other cylindrical container.
- Simply walking around the gap along an existing continuous countertop.

Solutions must follow ordinary physical principles.
Name a concrete drawback or failure risk for each solution.

The five solutions must use different movement mechanisms.
Changing the material or object does not make a mechanism different.

Return only a valid JSON array containing exactly five objects:
{"objects":"...","method":"...","drawback":"..."}

Maximum eight words per field.
No explanations or alternative suggestions.`

**The animation and visual-joke prompts are the cleanest starting pair.** They make the creative choices easy to compare, while the robot challenge also tests how well each model respects physical constraints.

--------------------------------------------------------------------------------
USER PROMPT 10
--------------------------------------------------------------------------------

hmmm these exclusion lists might be too long.. what options would even be left for the models that don't fall into any of these categories?

--------------------------------------------------------------------------------
CHATGPT RESPONSE 10
--------------------------------------------------------------------------------

**Yes—I overcorrected.** The animation prompt still leaves room, but the game and robot prompts exclude so many basic mechanisms that they risk becoming exercises in finding loopholes.

Animations still allowed would include:

- A zipper repeatedly catching on one stubborn tooth.
- A cardboard box folding shut while one flap keeps escaping.
- A shopping cart’s crooked wheel gradually steering it sideways.
- A row of books squeezing out a newly inserted book.
- A window blind rising unevenly and slowly revealing something unexpected.

Those could be good outputs. But **you want to observe the models’ creative preferences, not force them into a tiny remaining corner.** Excessive exclusions could actually make different models converge.

I’d trim each list to its most common defaults:

| Challenge | Keep these exclusions |
| --- | --- |
| Animation | Aquatic creatures; particles/fireworks; space/orbits; waves; bouncing balls; abstract geometric screensavers |
| One-button games | Endless runners/Flappy Bird; shooters; clickers; rhythm games; stacking; familiar arcade recreations |
| Visual jokes | Toasters/coffee makers; alarm clocks; missing socks; tangled cables; romance; objects fearing their intended use |
| Robot crossing | Flying/teleportation; outside assistance; powered transport; conventional bridges |

Keep the requirement that **the five ideas use different underlying mechanisms**, because that encourages variety without eliminating entire creative territories.

Actually, for your investigation, **some common answers are useful**: you want to see whether Pareto and a particular GPT model repeatedly favor the same combinations. Exclude the few overwhelmingly popular defaults—jellyfish, particles, planets—but leave enough freedom for recognizable model preferences to emerge.

I’d start with the animation prompt using that shorter list. The robot challenge is less suitable for this particular experiment because physical feasibility can dominate creative preference.
