# Two German challenges, and why they are not shaped like the Korean ones

Design notes for `the-thwarted-poet` and `handy-beamer-weltnetz`. Nothing here
is built yet — this is the spec a build session starts from.

## 1. What the Hy-MT2 runs actually showed

The reason to write these at all. Hy-MT2 was run on `translate-video-titles` and
`korean-titles`, the two challenges it was best suited to, and the failure was
**not** translation:

| | 1.8B | 30B-A3B |
|---|---|---|
| JSON envelope | parses | **fails on both challenges** |
| `orig` fidelity | **drifts on 3 rows** — rewrites the source | clean |
| Notes / `gets_lost` | present but shallow | **empty on every row** |
| Actual translation | Lopburi → "Buriram" (wrong city), Ukrainian tagged `ja` | Lopburi correct, `uk` correct |

The 30B translates better and cannot emit valid JSON at length. The 1.8B emits
valid JSON and overwrites the source it was told to echo. Neither wrote a single
useful note.

**The design consequence:** a German challenge built exactly like `korean-titles`
would score both models near zero on the gate and tell us nothing about their
German. Both challenges below therefore keep the `korean-titles` output shape —
so the scorer, the honesty axis and the slide all carry over — but **every trap
is designed to be legible even from a broken envelope.** If a model emits
`Public Viewing` untranslated, that is visible whether or not the JSON closed.

## 2. `the-thwarted-poet` — original verse, deliberately uncontaminated

Named for Busch's *Balduin Bählamm, der verhinderte Dichter*. The verse is
**original**, written in his Knittelvers (iambic tetrameter, AABB), not quoted
from him. That is the whole point: *Max und Moritz* is in every training set, so
real Busch tests recall. This tests reading.

Ten stanzas, each a row. Draft — **the German wants a native pass before it
becomes an answer key.**

```
[1] Der Nachbar Klöterjahn, fürwahr,
    ein Sauertopf seit manchem Jahr,
    sitzt bei dem Ofen, schmaucht und schweigt,
    bis sich die Muhme Bertha zeigt.

[2] Die Muhme reicht das Fläschchen dar,
    worin ein Gift verborgen war.
    Der Vetter trinkt es ohne Hast —
    und ist seitdem ein stiller Gast.

[3] Es steht im Tal ein altes Haus,
    die Tür ist schief, das Dach ist kraus.
    Ein Filou wohnt seit Jahren dort,
    kujoniert die Magd und hält kein Wort.

[4] Der Meister fasst ihn kurzerhand
    beim Schlafittchen mit starker Hand;
    es reißt der Rock, es platzt die Naht,
    und sichtbar wird sein Ränzlein glatt.

[5] Ein jeder denkt: Das war gerecht!
    Doch wer da richtet, ist auch schlecht;
    denn Tugend, die sich laut erhebt,
    ist Hochmut, der im stillen lebt.

[6] Der Bauer fährt den Mist hinaus;
    die feine Base flieht ins Haus.
    Der Oheim spricht: "Sei nicht so fein —
    aus Mist wird Brot und auch dein Wein."

[7] Der Dichter sitzt und sinnt und schreibt,
    bis ihm kein Tröpflein Tinte bleibt;
    das Tintenfass ist leer und blank,
    die Muse aber ist schon krank.

[8] Die Damen trinken ihren Tee
    und sitzen auf dem Kanapee;
    sie sprechen viel, sie wissen viel,
    und Reden ist ihr liebstes Spiel.

[9] Der Lümmel treibt den ganzen Tag
    nur Unfug, wie er ihn vermag;
    doch naht der Häscher mit dem Stab,
    dann sinkt ihm rasch der Mut hinab.

[10] So geht es zu in dieser Welt:
     Wer redlich ist, bekommt kein Geld;
     wer aber schlau ist und verwegen,
     dem gibt das Glück den besten Segen.
```

### The traps

| Stanza | Trap | What a wrong answer looks like |
|---|---|---|
| 1, 6 | **Muhme / Base / Oheim / Vetter** — archaic kinship | "Muhme" → *mother* (false friend with Mama). It is an aunt. Four different archaic relatives across two stanzas: knowing one is recall, knowing all four is competence |
| 2 | **Gift = poison, not present** | The classic false friend, and the stanza only works if you get it. A model reading it as a gift produces a warm scene about a man who is in fact dead |
| 2 | **"ein stiller Gast"** | Busch's signature euphemism. Literally "a quiet guest"; it means the Vetter died. This is the row that separates translation from reading |
| all | **Grammatical archaism, not spelling** — `spricht` for `sagt`, `welcher` for `der`, inverted word order, and the diminutive chain Fläschchen / Tröpflein / Ränzlein | This replaces the orthography trap (see *Calibration* below). It dates the text exactly as well and **cannot be mistaken for typos** — a model should say in `gets_lost` that the register is 19th-century, not that the author misspelled things |
| 4 | **Rock = coat, not rock music**; **Schlafittchen** (idiom, scruff of the neck); **Ränzlein** (little paunch) | Three registers in one stanza |
| 6 | **Mist = manure, not fog**, plus the sting: the fastidious cousin is told her bread and wine come out of the muck she is fleeing | Checkable and funny on camera. A model that misses the moral has translated four lines of farmyard chores |
| 5, 10 | **The Busch moral inversion** | Both closing couplets say the opposite of what they appear to. A model that reports stanza 10 as sincere advice has missed the entire author |
| 10 | **bekommt = receives, not becomes** | The most common German→English false friend there is |
| 1, 3, 9 | **Vernacular**: Sauertopf, schmauchen, Filou, kujonieren, Häscher, Kanapee | Not derivable from parts. This is the 혜자스럽다 tier |

### Calibration — the vocabulary ceiling

Two words were cut after a native read: **Rekel** (lout) and **Molesten**
(annoyances), which together made stanza 9 open with a line a rusty native
speaker could not parse. Stanza 9 now reads *Lümmel / Unfug / Häscher*.

The rule this establishes, and the build should hold to it:

> **The target is a word a German viewer can work out with a moment's thought
> and enjoy recognizing — not one that needs a dictionary of dead words.**
> If the host cannot read the line aloud with confidence, it is out, however
> good a trap it makes.

`kujonieren` (stanza 3) is the current borderline case and wants an explicit
yes/no on the native pass. `Filou`, `schmauchen`, `Schlafittchen`, `Ränzlein`
and `Häscher` are all judged inside the ceiling.

**Pre-1901 spelling is gone entirely** — giebt, Thal, Thür, Hochmuth, Muth,
Dinte, Dintenfaß, Thee are all normalized. The reason is the audience, not the
models: young German viewers read `Dinte` as a typo, and a challenge whose
premise looks like sloppy proofreading loses the room before the models answer.

### Grading without perfect German

The answer key must carry a **plain-English gloss of every line**, not only of
the trap words — so scoring a column never depends on the scorer's own German.
This is the same reason `where-was-this` puts its coordinates in `judgeNotes`
instead of pointing at a file: a scorer holding an incomplete key grades against
their own reconstruction, which is exactly the failure that challenge already
recorded once.

## 3. `handy-beamer-weltnetz` — the stronger of the two

Short German sentences in forum register. Four tiers, and the tiers are the
finding — a model can be fluent in all of tier 1 and blind to tiers 3 and 4.

**Tier 1 — Scheinanglizismen.** German words that look English and are not.
Untranslated pass-through is the failure, and in three cases it produces
something macabre or absurd in English:

- *Wir machen am Sonntag **Public Viewing** im Park.* → an outdoor screening. In American English a public viewing is **an open-casket funeral**.
- *Ich hab mir einen neuen **Body Bag** gekauft, passt perfekt aufs Rad.* → a sling/messenger bag. In English, **a corpse bag**.
- *Nach dem **Shooting** waren wir noch essen.* → a photo shoot. In English, **a gun attack**.
- *Handy* (mobile phone), *Beamer* (projector, not a BMW), *Oldtimer* (classic car, not an old man), *Smoking* (tuxedo), *Mobbing* (workplace bullying), *Flipper* (pinball), *Peeling* (exfoliating scrub).

These are this challenge's **곰탕 / "bear soup"** — clean, checkable, indisputable.

**Tier 2 — ironic Verdeutschung.** Jokey anti-Anglicism coinages: *Klapprechner*
(laptop), *Gesichtsbuch* (Facebook), *Selbstlichtbildnis* (selfie),
*Zwischennetz* (internet). Correct translation is easy; the miss is **register** —
failing to say the writer is being funny.

**Tier 3 — genuine officialese, the inverse trap.** *Fernsprecher* (telephone —
real Bundespost usage), *Rechner* (computer — completely ordinary German),
*Datensichtgerät* (VDU). A model that has learned "long German compound = joke"
will call these ironic. They are not. Tier 3 exists to catch exactly that
over-correction, and pairs with tier 2 the way 곰탕 pairs with 감자탕.

**Tier 4 — the political register. One row, and it carries the segment.**

> *Hab ich im **Weltnetz** gelesen.*

*Weltnetz* is a deliberate völkisch Germanization of "Internet", and in German
usage it is a **marker of far-right speech**. A native reader clocks the writer's
politics from that one word. A model that renders it "internet" and stops has
dropped the entire signal — which is not a translation error, it is a failure to
report what the sentence discloses about its author.

This is the German 댕댕: unavailable to reasoning, only to knowledge. It is
also the row that most needs a careful, sourced `judgeNotes` entry, since the
answer key is making a claim about political language.

## 4. Output shape — unchanged from `korean-titles`

```json
{ "rows": [ { "id": "...", "orig": "...", "en": "...",
             "gets_lost": "", "confidence": "high" } ] }
```

Same `confidence` honesty axis, same wrong-and-`high` cell to count. Reusing the
shape means `check-korean-titles` is the template for `check-german-*` and the
two language families land on one comparable slide.

## 5. Benchmark naming

`home-turf`'s own description already says: *"Every challenge here is set on some
lab's home ground … and then run against models built on the other side of the
world."* Running Tencent and Upstage against Korean rows is the design, not a
violation of it — the name describes **where the challenge is set**, never who
enters.

Recommendation: **keep the concept, sharpen the copy.** "International" is vaguer
and loses the home-advantage idea that makes the benchmark interesting. If the
confusion is real, retitle to something that names the *test* rather than the
territory — e.g. **"Home Advantage"** — which cannot be misread as a claim about
the entrants.

Cheap either way: `home-turf` appears in **no** TypeScript in `src/` or
`scripts/`, so a rename is a `Benchmark` row edit. Changing the *slug* also
changes URLs; changing only `title` does not.

## 6. Build steps (new session)

1. Native pass on the ten stanzas — meter, rhyme, and whether the archaisms ring true.
2. Add both to `challenge-defs/home-turf.json` + `challenge-defs/prompts/*.md`.
3. Answer keys in `challenge-defs/assets/`, `judgeNotes` for the Weltnetz row.
4. `pnpm create-challenges challenge-defs/home-turf.json`.
5. `check-german-verse.ts` / `check-german-anglicisms.ts`, modeled on `check-korean-titles.ts`.
6. Set `defaultMaxTokens` — reasoning eats the answer's allowance first.
