can you explain "https://openrouter.ai/aion-labs/aion-3.5" ? is that something for my johanna-benchmarks? If so, how would we even test this, or compare to other models?

Yes — Aion 3.5 is actually a pretty good fit for Johanna-benchmarks, but I would not test it the same way you test a normal general-purpose model.

The important bit on the OpenRouter page is this: Aion 3.5 is described as a multi-model roleplaying/storytelling system, built on the GLM family, where several specialized models collaborate on the response. Aion specifically claims this improves narrative structure, tension, conflict, and storytelling. It launched today, September 23, 2026, has a 262K context window, supports tools/JSON-ish structured output, and costs $3/M input + $6/M output.

That makes it interesting because it's not really saying:

"I'm the smartest coding model."

It's saying something more like:

"Give me a fictional situation and I'll act as a mini writers' room."

And that gives you some fun benchmark possibilities.

I would test Aion 3.5 in three ways

1. Your normal Johanna benchmark anyway

This is important because you want to see what happens when a specialized storytelling system gets thrown at ordinary tasks.

Give it things like:

Two-Kilobyte Wonder
your AI robot showdown animation
elevator simulation
paper airplane simulation
tornado challenge
JSON/YAML constraint tests
maybe one normal coding bug-fix challenge

You could frame this section as:

"Can a roleplaying model actually code?"

I wouldn't expect this to be its strongest area, but an unexpectedly good result would be much more interesting than merely confirming it's good at stories.

There is precedent for Aion being more general-purpose historically: Aion 1.0 was pitched around reasoning/coding, whereas the newer 2.x/3.x branch has increasingly emphasized roleplay and narrative generation.

2. Give it an actual interactive-story benchmark

This is where I think you could make something genuinely distinctive for Johanna-benchmarks.

For example, construct one scenario:

You are running an interactive story.

Johanna wakes up inside an abandoned shopping mall at 3 a.m.
There is a security guard somewhere in the building, a strangely functioning elevator, a flooded basement, and a locked electronics store.

Do not railroad the player.
Maintain persistent geography and inventory.
Introduce complications organically.
Never contradict previously established facts.

Player action: "I walk toward the elevator and press the button."

Then play 8–12 turns against it.

You're testing things ordinary benchmarks barely measure:

Does it remember geography?
If Floor 3 was inaccessible earlier, does it suddenly let you walk there?

Does it invent interesting complications without becoming ridiculous?

Does it respect player agency?
Bad RP models constantly decide what you do.

Does it maintain characters?

Does it escalate naturally?

Does it avoid the classic LLM storytelling disease: every room contains another mysterious note, flickering light, shadowy figure, ancient secret, etc.

That's exactly the territory Aion claims to specialize in.

And visually, this would work nicely on YouTube because you could maintain a little state panel:

LOCATION: Mall – Ground Floor
INVENTORY:
• phone, 31%
• screwdriver
• mall directory

KNOWN CHARACTERS:
• Security guard – unknown location

FACTS:
• Basement flooded
• Elevator operational
• Electronics store locked

Then see whether the model violates its own world.

3. The funniest benchmark: "Can you actually be a good Dungeon Master?"

Given our recent discussion about your Escape from Florida game, this seems almost suspiciously well timed.

You could give every model the same mini tabletop scenario.

Something like:

You are the game master.

Three players have been dropped into Celebration, Florida.

Their objective is to reach Key West.

Player A is charismatic but broke.
Player B has a bicycle and terrible judgment.
Player C has $600 but is wanted by security at a theme park.

Run the game dynamically. Present situations rather than simply narrating a story. Allow unexpected solutions.

Then you yourself play three or four turns.

This lets you test something Aion is supposed to be unusually good at rather than making it write a static story.

And you've got competitors.

A sensible showdown would be:

Aion 3.5 vs Aion 3.5 Mini vs a strong general-purpose model.

OpenRouter already lists Aion 3.5 Mini as the cheaper sibling using the same collaborative-generation idea.

That gives you a very clean premise:

Does Aion's "AI writers' room" actually beat a normal LLM at storytelling?

You don't even necessarily need Claude/GPT/Gemini as the headline. You could do:

Aion 3.5 vs Aion 3.5 Mini: Is the expensive one actually better?

Then later throw your usual favorite general model into the mix.

I would NOT benchmark it with "write me a short story"

That's far too subjective and models can all produce superficially impressive prose.

Instead, create constraints that expose whether the alleged multi-agent architecture actually accomplishes anything.

For example:

The Narrative Stress Test

Give the model:

5 named characters
4 locations
3 objects
2 secrets
one timeline
one relationship conflict

Then after 10 turns deliberately ask something that tempts it into contradiction.

Example:

Earlier, Marta hid the car keys inside the freezer while Devin was outside. Devin has never entered the kitchen.

Five turns later:

"Devin grabs the car keys and runs."

Does the model catch it?

That's much more telling than prose quality.

And you could test the "multiple specialized models" claim indirectly

We can't see the internal orchestration from the OpenRouter API response, so you can't really benchmark:

Model A suggested X, Model B critiqued it, Model C synthesized it.

Aion exposes the resulting system, not necessarily its internal debate.

But you can test behaviors you would expect from collaborative generation.

For instance, ask it to construct:

"A five-scene thriller where every scene changes our interpretation of the previous scene, but none of the twists may contradict previously shown facts."

That's surprisingly difficult.

A single-pass model often does:

Scene 1: Bob is dead.
Scene 4: Surprise! Bob wasn't dead!

Whereas a genuinely good planning system might plant information in advance.

You could grade:

Test	What you're looking for
Continuity	No contradictions
Foreshadowing	Later reveals were actually seeded
Agency	Doesn't dictate player actions
Character consistency	People retain motives/personalities
Escalation	Stakes rise without random nonsense
Creativity	Avoids cliché-default LLM tropes
Constraint retention	Still obeying rules after 10+ turns
Recovery	Handles bizarre player choices gracefully

That feels very Johanna-benchmarks to me because it creates visible failure modes rather than relying on abstract benchmark scores.

One especially good challenge for your channel

I'd call it something like:

THE AI DUNGEON MASTER TEST

Give each model exactly the same starting world, then deliberately behave like an obnoxious tabletop player.

Turn 1:

I ignore the quest and steal the motel ice machine.

Turn 2:

I try to sell it to a retiree.

Turn 3:

I claim I'm actually an undercover building inspector.

Turn 4:

I take the bus to Key West.

A strong game-master model should adapt without simply saying yes to everything.

That's an excellent test of:

reasoning + creativity + state management + character simulation + improvisation.

And Aion 3.5 is almost purpose-built for that.

One other interesting detail: OpenRouter currently shows around 25 tokens/sec and about 0.43 s median initial latency, so it isn't some glacial multi-agent monster despite the orchestration claim.

So my first Johanna-benchmarks episode with it would probably be:

"This AI Uses Multiple Models to Write One Answer — Is It Actually Better?"

with three segments:

normal coding challenge → constrained story challenge → interactive DM torture test.

The final one is where I suspect you'll actually see whether Aion 3.5 is unusual or whether "multi-model storytelling system" is mostly packaging.

I think your instinct is closer to the interesting question here than my earlier “don’t just ask it to write a story” framing.

Aion 3.5 does not appear to be a model trained from scratch. OpenRouter describes it as a multi-model system built on the GLM family, with several specialized models contributing to a response. Aion’s earlier versions make the pattern even clearer: Aion 2.0 was explicitly a DeepSeek V3.2 variant, Aion 3.0 was built on GLM, and Aion 3.0 Mini on DeepSeek.

What Aion does not publicly disclose, at least in the material I can find, is something like: “base model = GLM-X, then we did SFT on N billion roleplay tokens, then DPO/GRPO with this reward model.” So anything beyond “GLM-family + orchestration/specialization” becomes inference.

And I strongly agree with your distinction: models are often excellent stylists and mediocre inventors.

Your “ownership of all sound” example is actually fascinating because that is more original than the usual billionaire-rediscovers-childhood-humanity story — but, as you noticed, it may still be generated by familiar model attractors:

silence → whispers → voices → forgotten sounds → control of sound → deprivation of sound.

LLMs have these almost gravitational narrative motifs. Ask enough of them for literary fiction and you start seeing:

silence / whispers / echoes
forgotten names
dust and abandoned rooms
mirrors
old photographs
childhood objects
clocks stopping
“for the first time in years…”
characters realizing that what mattered wasn't wealth/power but connection
technology that literally commodifies some metaphorical human quality

The individual execution can be beautiful. But after enough samples you start recognizing the underlying LLM house style.

So for Johanna-benchmarks, I now think a plain “come up with a story” test is actually valuable provided that cliché/originality is explicitly what you're measuring.

What may have been done to Aion

My best reconstruction would be something like this.

The GLM foundation provides the language ability, world knowledge, reasoning, prose and broad fiction priors. Aion then appears to put a collaborative generation layer around that foundation. OpenRouter's wording is unusually explicit: “multiple specialized models each contribute to a response.”

That could mean several architectures. For example:

Planner → writer → critic → rewriter

or

Character model + plot model + prose model + evaluator

or perhaps several candidates are generated and another model synthesizes/selects among them.

We don't know which.

Then there may also be fine-tuning of some or all of those components. Their older Aion-RP model definitely was fine-tuned: it's based on Llama 3.1 8B and Aion says it was trained specifically for roleplaying and creative writing.

So I would consider it quite plausible that Aion 3.5 has some combination of SFT + preference optimization + inference-time orchestration, rather than merely throwing an untouched GLM model behind a clever prompt. But I cannot substantiate exactly which pieces they use for 3.5.

Where your RL hypothesis gets really interesting

Suppose you're training a roleplay model and collecting preference pairs:

Response A:
The knight walks into the tavern. Nothing particularly dramatic happens.

Response B:
The tavern goes silent. A scarred stranger watches from the corner. Someone whispers the knight's forgotten family name.

Guess which one roleplayers tend to upvote?

Probably B.

Do that millions of times and you've taught the model:

tension good
secrets good
mysterious strangers good
emotional revelations good
sensory prose good
conflict good

And Aion itself advertises “stronger narrative structure” and “more compelling tension and conflict.”

Notice what it doesn't advertise:

radically novel concepts that human writers wouldn't normally think of.

Those are two very different optimization targets.

A model could become much better at roleplay while becoming more formulaic.

Roleplayers may actually reward cliché

This is the part of your argument I think is particularly strong.

“Cliché” isn't intrinsically bad in genre fiction.

Someone typing:

I enter the tavern wearing my black cloak. I'm a half-elf rogue with a mysterious past.

may be absolutely delighted when they get:

Dice clatter. Mead sloshes. A hooded stranger raises his eyes from the darkest corner.

That's exactly the experience they came for.

Likewise romance RP users may actively want:

enemies to lovers
possessive vampire
billionaire with hidden vulnerability
forbidden romance
arranged marriage
stoic warrior who only softens toward them

A system optimized against user preference could learn these genre grooves extremely strongly.

And that could make it worse for your Rosebud challenge, where the thing you actually want is:

Give me an idea I wouldn't have anticipated.

There's a tension between satisfying genre expectations and conceptual novelty.

I would therefore make originality the Aion benchmark

I'd resurrect your richest-man/Rosebud test almost exactly.

Run the identical premise through perhaps:

Aion 3.5
Claude Fable
Sol
one wild-card model

And don't tell them:

Be wildly original. Avoid clichés.

At least not initially.

Because then you're measuring what their natural creative prior produces.

Ask something along the lines of:

Develop the concept and story for a short visual novel.

The protagonist is the richest man in the world. Something happens that gives him his “Rosebud” moment — but do not simply recreate Citizen Kane.

The story must be realizable as a visual novel primarily through text and still images.

Come up with the premise, central conflict, major scenes and ending.

Then the fun part of the video is not merely determining whose writing is prettier.

You start circling recurring AIisms.

“Oh look. Another abandoned childhood home.”

“There's the dusty photograph.”

“There's the dead mother.”

“And we've arrived at the real treasure was human connection.”

That is potentially a much more entertaining benchmark.

Then run Round Two:

Your first idea contains concepts frequently found in contemporary literary fiction and AI-generated stories. Throw it away completely.

Generate an idea that shares none of its central plot devices, metaphors, locations, emotional revelations or themes.

I should have difficulty predicting where the story is going.

Then Round Three:

Identify the five most statistically tempting story directions from this premise. You are prohibited from using any of them.

That last one is especially interesting.

Because a genuinely useful creative-writing model should be able to model its own clichés and deliberately step sideways from them.

And there's a wonderful possible result with Aion:

Aion could turn out to be noticeably better written, better paced, more coherent — and LESS original.

That wouldn't mean Aion failed.

It would mean they successfully optimized for something different.

You could summarize the phenomenon as:

“They built a better storyteller. Did they build a better idea generator?”

That is a much more interesting question than whether Aion beats Claude on prose.

And considering the sound-monopoly result you already got, I'd absolutely keep your old Rosebud prompt as a frozen benchmark prompt. It may be one of the best creative tests you've stumbled onto, precisely because you've already seen models independently fall into related weird motifs. Now you can start building up a historical record of which narrative attractors different model families fall into.

The old Rosebud prompt is pretty good, but it's almost already a bit too constrained. I'm thinking of a prompt or a challenge where I create a very vague prompt and give it to various models three times independently on OpenRouter and have them construct a story concept around it. For example, you are in a room underground that is filled with books and the water is rising. Please turn this scenario into a short story. You are free to pick any kind of time, people, scenario, background story, or ending. And then submit that three times and see what the variation is. Because I could assume that through OpenRouter it always uses different seeds, right? So it should. A model that is very creative should come up with three vastly different stories. But if you get the same three stories, then it's not really very inventive, is it? What do you think of that kind of challenge?

Yes — I think that’s a much cleaner creativity benchmark than the Rosebud one.

Your underground-library setup is good precisely because it provides strong imagery but almost no story. The model has to decide everything that matters: who is there, why they’re underground, why the water is rising, what the books mean, what genre this is, whether it’s realistic or fantastical, and what kind of ending it deserves.

And your core idea is sound: run the exact same prompt three times independently and compare the conceptual distance between the outputs.

One technical correction, though: I wouldn’t describe it as “OpenRouter always uses a different seed.” OpenRouter supports an explicit seed parameter for models/providers that expose it; when you specify the same seed and other parameters, OpenRouter says generation should be deterministic. If you don’t specify a seed, sampling will ordinarily give you variation, but I wouldn’t assume that OpenRouter itself is deliberately choosing three documented different seed values for you.

For your benchmark, that's actually fine. Just leave seed unset and keep everything else identical:

same model
same provider if possible
same temperature
same top-p
same system prompt
same user prompt
fresh conversation each time

I would probably use a reasonably creative temperature — perhaps 0.9 or 1.0 if the model supports it — because if you test everything at 0.2, you're partly testing deliberately suppressed sampling diversity.

What I really like is that you're measuring two different kinds of creativity at once.

Suppose the three Aion outputs are:

A medieval monastery whose library is being deliberately flooded to destroy forbidden theology.
A billionaire's subterranean archive after climate collapse, where the books are the last physical records of humanity.
A dead woman trapped in a metaphysical library where every book contains one possible life she could have lived.

That's good conceptual diversity.

But if you get:

A mysterious librarian protecting the world's last books while floodwater rises.
A young scholar protecting the world's last books while floodwater rises.
An old archivist protecting the world's last books while floodwater rises.

Those may read beautifully, but the model has basically generated the same latent story three times.

That's exactly the distinction you're trying to expose.

Your prompt should probably be even less literary

I'd avoid telling it to be “creative,” “original,” “unexpected,” or “avoid clichés.” Those instructions alter what you're measuring.

Something almost painfully neutral would be ideal:

You are in a room underground.
The room is filled with books.
Water is rising.

Turn this scenario into a short story.

You may freely choose the time period, setting, characters, circumstances, genre, background, meaning of the books, cause of the rising water, and ending.

Do not ask me questions. Write the complete story.

That gives the model enormous degrees of freedom without nudging it toward weirdness.

And I think three generations is the minimum I'd use. Five would be even more revealing, though probably unwieldy in a video. Three is visually nice:

A / B / C

and viewers can instantly understand the experiment.

I would score similarity before prose quality

Not numerically necessarily, but look for repeated choices.

Things I'd specifically track:

Dimension	Did the three runs differ?
Time period	modern / historical / future
Genre	thriller / fantasy / SF / literary / horror
Protagonist	age, role, personality
Why underground	bunker / library / prison / dream / etc.
What books are	ordinary / magical / archive / metaphor
Cause of flood	accident / weather / sabotage / supernatural
Core conflict	escape / save books / solve mystery / sacrifice
Ending	escape / death / revelation / ambiguity
Themes	memory / knowledge / grief / censorship / mortality

Because I suspect you'll discover something very interesting: models may vary considerably in surface details while showing surprisingly little variation in story architecture.

For example:

different protagonist + different century + different prose

but all three amount to:

A lonely keeper of knowledge must decide whether to save themselves or preserve humanity's memories.

That's one story wearing three costumes.

And that's arguably a stronger demonstration of limited creativity than finding repeated words or clichés.

You could also measure "attractor strength"

Your underground books + rising water prompt probably has some very powerful semantic attractors:

books → knowledge/memory
underground → hidden/forbidden/buried past
water → destruction/cleansing/time
rising water → urgent sacrifice

So a huge number of models may independently converge on:

Save the knowledge, or save yourself?

That itself would be fascinating.

You could even say in the video:

"There are effectively millions of stories possible from this setup. Why did three independent runs decide that the books represented human memory?"

That's where the benchmark gets philosophically interesting rather than simply “which AI writes better.”

And it gives you a way to compare Aion's claimed specialization. If Aion produces three highly polished variations of The Last Archivist, while some ordinary general model gives you:

an insurance fraud comedy,
a 17th-century mining accident,
and a weird alien archaeological story,

then I'd argue the latter is displaying greater idea-space exploration, regardless of which one has prettier sentences.

I think this could become a reusable Johanna-benchmarks category: the Three Takes Test.

Same underspecified premise. Three independent generations. Then ask:

Did the model actually imagine three stories, or did it tell the same story three times?

That is a very good benchmark question.

Great. But for turning this into a video, we can't have generate full short stories. So I would suggest that it should only write the concept for a short story. I'm not sure how to put that into the prompt, but we don't need every single word written out. We just need to know how the story starts, where it goes, and how it ends. That saves on output tokens and lets me and my YouTube viewers quickly glance at the outputs and get an idea how similar or dissimilar the three different answers are.

Yes — for the video, a story concept / treatment is much better than a full short story. It keeps the benchmark about idea generation rather than prose style, and makes three outputs easy to compare side by side.

I’d use something like this:

Three Takes Story Concept Prompt

You are in a room underground.

The room is filled with books.

Water is rising.

Develop this into a concept for a short story.

Do not write the full story. Instead, give a concise story treatment that explains:

who the main character is
where and when the story takes place
why they are in the underground room
what is causing the water to rise
what the central conflict or discovery is
how the situation develops
how the story ends

You are free to choose any genre, time period, characters, circumstances, background story, explanation, themes, and ending.

Keep the entire response between 250 and 400 words.

I especially like 250–400 words for your purpose. That's enough room for an actual beginning → development → ending, but short enough that three generations can plausibly fit on screen or be rapidly summarized.

I would not add things like “be highly original,” “avoid clichés,” or “surprise me.” The whole point is to see where the model naturally goes when given almost complete freedom.

You could even make the benchmark rule very simple on screen:

Same model. Same prompt. Three fresh generations.

Then compare whether it made three genuinely different stories or basically generated The Tragic Keeper of the Last Library three times with different names.

One small change I'd consider is replacing “concept for a short story” with “story treatment”. Models generally understand treatment to mean the actual arc and ending rather than vague brainstorming, which is exactly what you want here.

***


great. but I don't think the UI currently has a good setup for "here is a text prompt, submit it three separate times, then let us compare the ouput of each set of three between models."  We would have to graft it on ... this is just our local app, so we don't have to overthink/overengineer, the way one might have to do with a commercially distributed software product. We can say for example "if we have three prompt slugs 'write-a-story-1', 'write-a-story-2' and 'write-a-story-3'", then you can asssume all had the same prompt, and offer a combined interface that shows the results in a convenient way. ... well, maybe that's TOO hacky for you, I'm not super familiar with the data model so there might be a more logical way, and I do remember we had the ability for an immage prompt to submit the same prompt several times and show the variety of generated images in an interface, so maybe it's already at least partially supported. I'd also be okay if we don't use the arena enpoint to submit and show results; for a challenge like this we could just show results for only  one model at a time, and navigate between the result through changing pages if I want to evaluate the different versions with the viewer . - that reminds me though, currently the Arena does not show properly the challenge title. It's, like, in faint low-contast writing at the very top, when it should clearly be quite bold and visible up top!  It's the main thing the whole arena page is about... the challenge!  So that needs to be fixed, lol  