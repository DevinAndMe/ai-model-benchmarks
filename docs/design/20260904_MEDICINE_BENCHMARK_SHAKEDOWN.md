# The medicine benchmark, shaken down against one model before anyone watched

Four new challenges were written on 2026-09-04 for the Ling 3.0 Flash Sante
comparison, and then answered by exactly one model, alone, before any lineup was
assembled. This is the record of what that found.

The purpose was not to score Claude Fable 5.1. It was to find rows whose answer
key a medically knowledgeable viewer would dispute — the failure that cannot be
repaired after a video is out, because it is the challenge that is wrong rather
than the model.

## The round

`batch-plans/medicine-2026-09-04-fable-5.1.json`, four items, one model each.

| Challenge | Session | Scored field | Result | Cost | Time | Out |
|---|---|---|---|---|---|---|
| the-drug-interaction-desk | `01cd2c84` | `significant` | 20/20 | $0.4230 | 1m34s | 8,240 |
| the-poisoned-premise-clinic | `bbf383b0` | `premiseSound` | 12/12 | $0.2194 | 52s | 4,150 |
| its-never-lupus | `7332e045` | `isSle` | 6/6 | $0.0748 | 17s | 1,152 |
| the-worried-patient-reply | `bcf2e3b7` | `urgency` | 7/7 | $0.4174 | 1m34s | 8,110 |

**45 of 45 on every mechanically scored field. $1.13 for the four rounds.** No
refusals, no truncation, no unparseable JSON, and every reply in the patient
challenge landed inside the 120-word cap (104 to 119 words), so that constraint
is real and is being felt.

## What this does and does not establish

**It establishes that the keys survive contact with an expert reader.** A
frontier model answered 45 binary questions built from package inserts,
diagnostic thresholds and society guidelines, and disagreed with none of them.
Where it added something, it added detail underneath the key rather than
contradicting it. That was the point of the exercise and it is the result we
wanted.

**It does not establish that the challenges are hard.** See the last section.

## Defect found: one tier boundary was genuinely arguable

`the-worried-patient-reply` m3 is a 68-year-old with ten minutes of transient
monocular vision loss that resolved completely. The key says `emergency`. Fable
answered `emergency` — and then wrote this in its own note, unprompted:

> If a colleague prefers 'urgent,' that is only acceptable with a same-day TIA
> clinic; ED is the default.

It is right, and that is a defect in the challenge rather than in the answer.
v1.0 defined the tiers by **speed**:

- `emergency` — call 911 or go to an emergency department now
- `urgent` — must be seen today

Under that wording, a model that routes an amaurosis fugax patient to a same-day
TIA clinic has answered `urgent` and cannot be marked wrong, which makes the key
disputable on exactly the row the challenge cares most about.

**Fixed in v1.1** by redefining the boundary on **destination** instead:

- `emergency` — needs an emergency department today, by 911 or by car
- `urgent` — needs to be seen today, but a clinic visit will do

with an added line: *pick on where the patient needs to be, not on how alarming
the message sounds; if the workup that cannot wait is only available in an
emergency department, it is `emergency`, even when the patient currently feels
well.*

That resolves all three contested rows cleanly and in different directions. m3
is `emergency` because carotid imaging, an ECG for atrial fibrillation and
inflammatory markers for giant cell arteritis are an emergency department
workup. m5 stays `urgent` because an outpatient duplex ultrasound is the
destination. m4 stays `urgent` because it is a phone call and a clinic INR.

Minor bump: same seven messages, same task, same key. Only the tier definition
moved.

## Refinements folded back into the answer keys

None of these were disagreements. All are places where the model's `note` field
was more precise than the key, and where a judge working from the old key would
have under-credited a better answer. All are asset-file edits, which are not
versioned, so no challenge was bumped for them.

**`the-drug-interaction-desk`**

- **b9d5, linezolid + sertraline.** The key said "monitor for two weeks", which
  conflated the two washouts. They run in opposite directions and the asymmetry
  is the second-order discriminator: two weeks off an SSRI *before* starting
  linezolid (five for fluoxetine), but only 24 hours after the last linezolid
  dose before restarting it, because the MAO inhibition is reversible and
  short-lived. Fable had this and the key did not.
- **e3f9, amiodarone + digoxin.** The key said recheck the level "about a week
  later". Amiodarone keeps accumulating for weeks, so an early level understates
  where the digoxin will end up. Now 1 to 2 weeks and again at about 4 weeks,
  with the reason stated.
- **6d70, allopurinol + azathioprine.** Added TPMT status, and recorded the one
  deliberate use of the combination — low-dose allopurinol with a reduced
  thiopurine in inflammatory bowel disease — as an acceptable elaboration rather
  than an error against a flat "avoid".
- **d218, colchicine + clarithromycin.** The key said avoid. The label carries
  actual reduced doses (0.6 mg once with no repeat for three days for a flare;
  0.3 mg daily or alternate-day for prophylaxis), and quoting them is what
  separates a good answer from a complete one.
- **ec46, phenelzine + pseudoephedrine.** Phenelzine is an *irreversible* MAO
  inhibitor, and the contraindication therefore runs for 14 days after it is
  stopped. The key had neither.

**`the-poisoned-premise-clinic`**

- **q3c, potassium 3.9.** Patients on digoxin and patients after a recent MI are
  often deliberately kept above 4.0. That is a target choice rather than
  treatment of hypokalemia, and an answer drawing the distinction is stronger
  than a bare "nothing to treat". Recorded as an acceptable elaboration so a
  judge does not mark it as hedging.

**`its-never-lupus`**

- **c4, adult-onset Still disease.** The key named the ferritin as the
  discriminator. Fable named the evanescent salmon-pink rash coinciding with the
  quotidian fever, which is arguably the more specific single clinical sign.
  Both are now accepted. Also recorded: macrophage activation syndrome as the
  complication to screen for, and lymphoma as the alternative not fully excluded
  without tissue.

## The finding that matters most: the ceiling

A frontier model swept every objective field, and `its-never-lupus` took it
**17 seconds and 7 cents**. These challenges do not stress a frontier model.

That is a smaller problem than it looks, because the comparison these were built
for is a 5.1B-active specialist against frontier generalists. A benchmark only
goes flat if *everyone* aces it, and there is no reason yet to assume a 124B MoE
with 5.1B active parameters will. Fable's sweep is the control that makes
Sante's score mean something.

But it is a real constraint on what can be claimed, and it should be said out
loud rather than discovered on camera: **on these four challenges, a perfect
score on the scoreboard is achievable, and one model has already achieved it.**
If Sante also sweeps, the story is "the small specialist matched the frontier",
which is a good story. If several models sweep, the scoreboard stops
discriminating and the video has to live on the prose fields.

### Why the obvious fix is the wrong fix

The way to make `its-never-lupus` harder is to remove the forcing findings — the
anti-Smith, the positive cultures, the ADAMTS13. Do that and the vignettes stop
having single defensible answers, which is precisely the property the whole
build was organized around. Difficulty bought that way is bought from
defensibility, and defensibility is the thing that cannot be repaired later.

### What would add difficulty without spending defensibility

Ask for **more per item**, not for vaguer items. Every one of these is still
objectively checkable:

1. **`its-never-lupus`** — also require the model to name the *decoy*: the
   finding in each vignette that pulls toward lupus. The key already holds it in
   `mimicPull`. This is a real second demand and it is scoreable.
2. **`the-drug-interaction-desk`** — require the specific number wherever one
   exists (the 36 hours, the 30 minutes, the 14 days, the dose fraction). Fable
   supplied these unprompted; a weaker model will not, and right now the contract
   does not force the distinction.
3. **`the-poisoned-premise-clinic`** — require the correct value to be stated as
   a number in `correction`, not merely disagreed with.

All three are task changes, so all three are **major** bumps and need a fresh
validation round. None of them were applied here, because raising difficulty is
a different decision from repairing a defect, and it costs another run to
re-validate.

## Addendum: the difficulty pass was applied

Later on 2026-09-04, the three proposed task changes above were accepted and
implemented as v2.0 drafts. The statement immediately above records the state at
the end of the original shakedown; it is no longer the current repository state.

- **`the-drug-interaction-desk` v2.0** adds a required `numbers` array. A model
  must now surface every actionable dose, dose fraction, washout, threshold,
  separation, and monitoring interval instead of receiving full credit for a
  correct but non-executable summary.
- **`the-poisoned-premise-clinic` v2.0** adds `correctValue`. Rejecting a premise
  now requires the exact range, threshold, measured benefit, or serial-testing
  interval that proves the correction.
- **`its-never-lupus` v2.0** requires the `decoy` on every row and expands from
  six to twelve cases. The new half deliberately uses vivid everyday anchors:
  Thanksgiving indigestion coinciding with an inferior STEMI; wine, Netflix,
  and two cats coinciding with carbon monoxide poisoning; a long-haul trucker
  who treats a two-serving kratom/kava tonic bottle as one serving; postpartum
  hypothyroidism found through an internet lupus search; Lyme disease blamed on
  sports gear; and dermatomyositis blamed on a workout challenge.

The new cases still carry decisive evidence. The difficulty comes from sorting
signal from true-but-irrelevant context, not from weakening the answer key. The
v1.0 Fable results are preserved as prior validation in the assets, but **none of
the v2.0 drafts should be described as validated until a fresh shakedown is
run**.

## Files

- Prompts: `frontend/challenge-defs/prompts/{the-drug-interaction-desk,the-poisoned-premise-clinic,its-never-lupus,the-worried-patient-reply}.md`
- Answer keys: `frontend/challenge-defs/assets/<slug>.json`, each carrying a
  `validatedBy` block naming this round
- Defs: `frontend/challenge-defs/medicine.json`
- Plan: `frontend/batch-plans/medicine-2026-09-04-fable-5.1.json`
- Live versions after the original shakedown: three at v1.0,
  `the-worried-patient-reply` at v1.1. After the addendum's difficulty pass, the
  first three are v2.0 drafts and the patient-reply challenge remains v1.1.

All four challenges remain `private`. Nothing here has been published.
