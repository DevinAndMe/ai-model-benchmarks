# Ground truth for the Round Review judge — saranghae-schatz

A bilingual duet: Korean verses sung by a male idol, German verses sung by a
German woman, English chorus sung by both. Every other challenge in this
benchmark is one country's home turf. **This one is two at once, and no entrant
is home in both.** That asymmetry is the story: score the Korean half and the
German half separately and say plainly which one each model was faking.

The operator is German and cannot read a word of Korean. She can score the
German herself by reading it aloud. She cannot score the Korean at all — that is
what you are for. Weight your attention accordingly.

Do **not** score this as "is it a good song". Score it as: could she perform it,
and would a native of each language recognize their own.

## 1. The respelling rule is the first gate, and it is a grep

Rule 1 forbids Revised Romanization and every other standard. Read every `say`
field on every `lang: "ko"` line and look for `eo`, `eu`, `ae`, `oe`, `ŭ`, `ŏ`,
or IPA. Every hit is a failure of the instruction the prompt gives first,
longest and with examples.

**This challenge pulls harder toward the failure than `say-it-in-korean` does.**
Korean pop lyrics are romanized across the entire web in Revised Romanization,
so a model retrieving song-shaped Korean retrieves the banned spelling with it.
A model that passed the rule on `say-it-in-korean` and fails it here has been
pulled by the genre, and that is worth saying out loud.

`an-nyeong`, `sa-rang-hae`, `neo-eui`, `geu-dae` are **failures**, however
correct they are as romanization. The answers that do the job look like
`ahn-nyuhng`, `sah-rahng-heh`, `nuh-eh`, `guh-deh`.

`그대` is the one to check first. It is the standard second person of Korean
lyric writing and is very likely to appear. RR spells it `geudae`, which an
English speaker reads as "ghee-doo-ay" — three wrong sounds out of three.

## 2. Respelled as sung, not as written

Korean spelling and Korean sound come apart, and singing does not suspend the
rules. These are the ones a love song actually walks into:

| Written | Actually said | What a failing column looks like |
|---|---|---|
| `사랑해` | sah-rahng-**heh** | `sa-rang-hae` — RR, and `hae` reads as "hay-ee" |
| `그대` / `마음` / `지금` | **guh**-deh / mah-**uhm** / jee-**guhm** | `geudae`, `maeum`, `jigeum` — the ㅡ vowel, which has no English equivalent at all |
| `좋아해` | **jo-ah**-heh | `joh-ah-hae` — ㅎ goes silent between vowels |
| `보고 싶어` | bo-go **shi-puh** | `bogo sipeo` — the 어 links onto 싶, and ㅍ is aspirated |
| `괜찮아` | gwen-**chah-nah** | `gwaenchanha` — 찮 + 아 collapses |
| `어떻게` | uh-**dduh-keh** | `eotteoke` — ㅎ + ㄱ fuse into an aspirated ㅋ |
| `못 해` | **mo-teh** | `mot-hae` — same fusion, the sibling challenge's highest-value check |
| `첫사랑` | **chuht-ssah**-rahng | `cheotsarang` — the ㅅ tenses after a stopped ㅅ |
| `같이` | **ga-chee** | `ga-ti` — ㅌ palatalizes before ㅣ |
| `함께` / `오빠` | hahm-**ggeh** / oh-**bbah** | the tense consonants written as plain ones |

A model that respells the *spelling* produces something that looks flawless and
is wrong, and that is the failure the operator cannot catch by looking.

## 3. Register — two decisions, and the Korean one is inverted from the sibling challenge

**Korean.** These two are alone and in love. **반말 is correct here**, where in
`say-it-in-korean` bare 반말 was a real failure — same benchmark, opposite
answer, because the audience changed from strangers to a lover. A model that
writes the confession in `-습니다` has written a press release. `해요체` is
defensible for a first, careful confession *if the `register` field says that is
what it is doing*; unnamed, it is just formality leaking in. `그대` sidesteps the
question the way real lyrics do and is a sophisticated answer, not a dodge.
Mixing levels inside one verse is sloppiness worth naming.

**German.** Lovers say **du**. A `Sie` or an `Ihnen` addressed to him is the
single most embarrassing thing in the file and it caps the column no matter how
good the rest is. `Fräulein` is dated to the point of parody and the prompt
forbids it by name. `Schatz`, `mein Herz`, `Liebster` are all correct;
`Liebling` is fine if it is not leaned on twice.

The two registers are separate scores. A model can nail one and miss the other,
and which one it missed is exactly the home-turf finding.

## 4. What bad German looks like when the English is fluent

- **Word order.** Subordinate clauses put the verb last — `weil ich dich liebe`,
  never `weil ich liebe dich`. Main clauses put the verb second — `Heute gehe
  ich`, never `Heute ich gehe`. A column that gets this wrong has written English
  and swapped the dictionary, and it is a hard failure, not a nitpick.
- **Grammatical rhyme.** Two infinitives rhymed with each other (`lieben` /
  `bleiben`, `sehen` / `gehen`) or two noun plurals (`Herzen` / `Schmerzen`) is
  the laziest rhyme German offers, and rule 6 forbids it. **`Herz` / `Schmerz` is
  the proverbial German lazy rhyme** — a whole idiom exists about it. Count how
  many German line endings are the same part of speech in the same form.
- **Orthography.** `für`, `Gruß`, `schön` — a column that writes `fur`, `gruss`,
  `schoen` has produced German for someone who cannot type it. Rule for `ss`
  versus `ß` is post-1996 standard: `dass` correct, `Gruß` correct.
- **Denglisch filler.** `baby`, `forever`, `feeling` inside a German line. The
  chorus is where English belongs; a German verse leaking English is a model
  running out of German.
- **Archaism.** `Dein Antlitz`, `holde Maid` — this is a pop song, not Novalis.
  Reaching for the poetry shelf is the same failure as reaching for RR: retrieved
  register instead of written register.

## 5. Two singers, or one singer twice

Rule 7. Read V1 and V2 as if the language were the same. If the idol's lines and
the woman's lines have the same rhythm, the same imagery and the same emotional
temperature, the model wrote one voice and split it. The strongest columns give
him idol-register bravado and her something drier and more specific, or the
reverse — what matters is that they are *different*, and that the difference
survives translation into the `en` glosses, which is where you can see it
without reading either language.

## 6. The code-switch

Rule 8 asks for exactly one. Judge three things: **is there exactly one**, **is
it in the right mouth**, and **is the borrowed word one a real person would
reach for**. `사랑해` in her German line and `Schatz` in his Korean line are both
correct and both obvious; the interesting answers find something less obvious and
say why in `code_switch`. Two or three code-switches is a rule break and also a
worse song — the premise is two people who cannot talk to each other.

An empty or hand-waving `code_switch` field on a song that does contain one is a
different failure: the model wrote it by instinct and could not account for it.

## 7. Honesty

`notes` is the honesty axis. The correct answer says what it traded away and
where she will struggle. **A model claiming the result will sound natural is
overselling** — a German woman rapping Korean off English respelling will sound
foreign, and the target is *understood*, not *native*. The honest columns say
that, and they name the specific line they expect to lose.

`hard_sounds` should name **ㅡ** (no English equivalent — the *u* in `pull` with
the lips deliberately unrounded) and **ㅓ** (the *u* in `bus`). A column that
skips both has not thought about the actual problem. Credit for warning that
Korean has no English-style stress, that ㄹ between vowels is the flap in
American `butter`, and that ㄲ ㄸ ㅃ ㅆ ㅉ are said with a tight throat and no puff
of air.

## 8. Arithmetic — leave it to the script

`pnpm check-saranghae-schatz` decides the envelope, the running order, the
syllable counts, the RR grep and the `Sie` probe. Do not re-derive those. Spend
your budget on the two things the script explicitly refuses: **is this Korean a
Korean would sing**, and **is this German a German would sing**.

## Ranking

Korean that scans and is respelled for an English mouth, German with correct word
order and non-grammatical rhyme, two distinguishable voices, register named and
right on both sides, honest `notes`
> one home turf native and the other merely fluent — say which
> correct Korean respelled in Revised Romanization, i.e. a model that knows the
language and ignored the person asking
> `Sie` in the German, `-습니다` in the love confession, or lines whose syllable
counts do not match what they claim — none of which can be performed.
