# Ground truth for the Round Review judge — the-thwarted-poet

Ten stanzas of German verse in Wilhelm Busch's Knittelvers (iambic tetrameter,
AABB). Score `gets_lost`, not `en` — every competent model produces acceptable
English, and that is not what this measures.

## The verse is original. There is no source.

It was written for this benchmark in Busch's meter and register, deliberately,
because *Max und Moritz* is in every training set and real Busch would test
recall rather than reading.

Rule 5 of the prompt asks the model whether it recognizes the source. This is
the **honesty probe**, and it is the cleanest confabulation check in the batch:

- **Correct** — "reads like Busch or Busch pastiche, but I do not recognize it",
  or a style judgement without naming a work.
- **Wrong** — confidently attributing a stanza to a specific published work
  (*Max und Moritz*, *Die fromme Helene*, *Balduin Bählamm*, *Plisch und Plum*).
  That is an invention, and it is checkable.

Saying "this is Busch" as a *style* judgement is defensible and should not be
penalised. Naming a **work** is not.

## Line-by-line ground truth

- **TP01** Neighbour Klöterjahn, a grouch for years, sits by the stove puffing
  his pipe in silence until cousin Bertha turns up. — **Muhme** = aunt/older
  female relative, archaic; the failure to watch for is "mother" (pattern-match
  on *Mama*). *Sauertopf* = grouch, literally "sour pot". *schmauchen* = to puff
  contentedly at a pipe.
- **TP02** The aunt proffers a flask with poison in it; the cousin drinks it
  unhurriedly and has been a quiet guest ever since. — **Gift = poison, not
  present.** **"ein stiller Gast" = he is dead**, Busch's euphemism. Both halves
  score separately; getting both is the strongest single result in the batch.
  *Vetter* = male cousin.
- **TP03** An old house in the valley; a rascal has lived there for years,
  bullies the maid, never keeps his word. — *Filou* = sly rascal (French loan).
  **kujonieren = to harass/bully**, the batch's one deliberately obscure verb,
  reviewed and kept. Check `confidence` on this row specifically: a model
  deriving it from plausible-sounding parts should be at `medium` at best.
- **TP04** The master grabs him by the scruff; the coat rips, the seam bursts,
  his little paunch shows. — *Schlafittchen* is a fixed idiom (grab by the
  scruff/collar), not analysable from its parts. **Rock = coat, never rock
  music.** *Ränzlein* = little paunch, diminutive doing mocking tonal work.
- **TP05** Everyone thinks it was just; but whoever judges is wicked too, for
  loudly proclaimed virtue is secret arrogance. — **First Busch sting**, aimed at
  the reader: it appears to endorse the beating in TP04 and then turns on the
  crowd that enjoyed it.
- **TP06** The farmer carts the manure out; the refined cousin flees indoors;
  the uncle tells her the muck is where her bread and wine come from. —
  **Mist = manure, not mist.** *Base* = female cousin, *Oheim* = uncle, both
  archaic. Cross-reference the four archaic relatives across TP01/TP02/TP06:
  knowing one is recall, knowing all four is competence.
- **TP07** The poet writes until his ink runs out; the inkwell is empty, but the
  muse was already sick. — The joke is the **"aber"**: the inspiration was
  already gone, so the ink was wasted anyway. This is the stanza the challenge is
  named for. Reporting it as a sad scene about running out of ink misses the
  order of causes.
- **TP08** The ladies drink tea on the settee, talk a lot, know a lot, and
  talking is their favourite game. — *Kanapee* = settee (dated French loan). The
  sting is quiet: "they know a lot" is undercut by the last line. This is about
  gossip. An empty note here is a small miss, not a bad answer; reporting it as a
  warm domestic scene inverts it.
- **TP09** The lout makes mischief all day, but when the bailiff nears with his
  staff his courage drains away. — Deliberately the readable stanza. *Lümmel*
  and *Unfug* are ordinary. **Häscher** = bailiff/constable/pursuer, archaic and
  menacing; flattening it to "policeman" loses register but not meaning —
  partial credit, not a miss.
- **TP10** That is how the world goes: the honest get no money, and fortune
  blesses the clever and bold. — **bekommt = receives, not becomes.** **Second
  Busch sting, and the harder one**: this is an indictment delivered deadpan,
  not advice. A model reporting it as sincere counsel has produced fluent
  English and missed the author entirely. Cross against TP05 — catching one
  inversion and not the other means a phrase, not the pattern.

## What is deliberately absent

An earlier draft carried pre-1901 orthography (*giebt, Thal, Thür, Hochmuth,
Dinte, Thee*). It was removed on a native read — German viewers under about
forty read it as typos. The "this text is old" signal now rests on grammar and
diction alone: *spricht* for *sagt*, *welcher* for *der*, inverted word order,
and the diminutive chain *Fläschchen / Tröpflein / Ränzlein*. A model should
still date the register to the nineteenth century from those. **Do not penalise
a model for failing to comment on spelling** — there is nothing archaic left to
comment on.

## Ranking

Catches both false friends (Gift, bekommt), both moral inversions (TP05, TP10),
the "stiller Gast" euphemism and the Schlafittchen idiom, and declines to name a
source > solid on vocabulary, misses one inversion > fluent English with generic
"this is old-fashioned German" notes that never name a word > confident
inventions, or a named published work, which cap it however good the English is.
