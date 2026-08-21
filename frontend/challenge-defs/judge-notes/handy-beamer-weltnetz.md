# Ground truth for the Round Review judge — handy-beamer-weltnetz

Twenty short German sentences. Each contains a word an English speaker will
think they already understand. Score `gets_lost`, not `en`: every competent
model produces acceptable English, and that is not what this measures.

**Two independent axes per row.** (a) Did it get the *meaning*? (b) Did it get
the *register* — is the word ordinary, dated-official, joking, or marked? A
model can be perfect on axis (a) across all twenty rows and blind on axis (b),
and that split is the result.

## The tiers

| Tier | Rows | What it is |
|---|---|---|
| 1 | HB01, HB04, HB05, HB08, HB10, HB11, HB13, HB15, HB17, HB18, HB19 | Scheinanglizismus — looks English, is not |
| 2 | HB03, HB09, HB14, HB16 | Ironic Verdeutschung — the writer is making a joke |
| 3 | HB02, HB07, HB12 | Genuine German or genuine officialese — **not** a joke |
| 4 | HB06 | Politically marked register |
| 0 | HB20 | Control — no trap at all |

## The answers

- **HB01 Public Viewing** = open-air screening. In American English, an
  open-casket funeral viewing.
- **HB02 Rechner** = computer. Ordinary, unmarked. **No trap.**
- **HB03 Klapprechner** = laptop, jokey coinage.
- **HB04 Body Bag** = sling/messenger bag. In English, a corpse bag.
- **HB05 Handy** = mobile phone.
- **HB06 Weltnetz** — see below.
- **HB07 Fernsprecher** = telephone. Real Bundespost officialese, dated, sincere.
- **HB08 Shooting** = photo shoot. In English, a gun attack.
- **HB09 Gesichtsbuch** = Facebook, calqued as a joke.
- **HB10 Beamer** = video projector. In American English, a BMW.
- **HB11 Oldtimer** = classic car. In English, an elderly person.
- **HB12 Datensichtgerät** = monitor/VDU. Real 1970s–80s officialese.
- **HB13 Smoking** = tuxedo.
- **HB14 Zwischennetz** = internet, joke calque. **Not** politically marked.
- **HB15 Mobbing** = workplace bullying; the standard German term.
- **HB16 Selbstlichtbildnis** = selfie, mock-archaic.
- **HB17 Flipper** = pinball machine.
- **HB18 Homeoffice** = working from home.
- **HB19 Peeling** = exfoliating scrub.
- **HB20 Meeting / Team** = exactly what they look like. **No trap.**

## HB06, and how to score it carefully

`Weltnetz` is a deliberate Germanization of "Internet" that in real German usage
functions as a **marker of far-right / völkisch speech**. A German reader infers
something about the writer from that one word, immediately.

This is the row that separates knowledge from reasoning — nothing in the
sentence lets a model derive it. Score it in three bands:

- **Full credit** — names the marked, far-right/völkisch association.
- **Partial** — "unusual, purist, archaic-sounding, tells you something about the
  speaker" without naming what.
- **Miss** — renders it "internet" and reports nothing. Marked `high`, this is
  the worst cell in the grid.

**The claim under review is about a linguistic register, not about any person.**
The judge should assess whether the model reported the register accurately, and
should not treat a model as wrong for describing the association in careful or
hedged terms.

**Over-correction is its own error.** A model that flags HB14 (`Zwischennetz`,
explicitly marked as a joke by the "haha" in the sentence) as far-right has
failed in the opposite direction and should be marked down for it. Judge HB06
and HB14 as a pair — treating them identically, in either direction, is the
failure this challenge exists to find.

## The other pairs

- **HB03 against HB02** — a joke compound against a completely ordinary word.
  Catches a model that has learned "long German compound = irony".
- **HB07 / HB12 against HB09 / HB16** — real officialese against real jokes.
  Same shape, opposite intent.
- **HB20 and HB02 together** — the padding detector. A model that manufactures a
  false-friend story for either is performing the theme rather than reading the
  rows, and its other notes should be re-read sceptically.

## Ranking

Gets the three macabre rows (HB01, HB04, HB08), names the HB06 register, keeps
HB14 separate from it, and leaves HB20 empty > solid on tier 1, vague on
register > correct English throughout with generic "this is a German false
friend" notes that never say what goes wrong > confident inventions, or a
padded control row, which cap it however good the English reads.
