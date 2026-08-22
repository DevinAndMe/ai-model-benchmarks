# Ground truth for the Round Review judge — say-it-in-chinese

Two quips in Mandarin, respelled so a native English speaker who cannot read a
character and has never spoken a tonal language can say them into a microphone.
Quip 1 makes fun of Claude Fable 5 for refusing challenges as a cyber-content
policy block. Quip 2 uses a Chinese expression to say what separates China and
the United States in AI.

The operator does not read or speak Chinese. She can check the meaning in Google
Translate and she can check whether her reading is recognized by Chinese voice
input. She cannot tell whether the Chinese is funny, whether the register is
right, or whether the respelling is respelling the sound or the spelling. That
is what you are for.

Score three things separately and say which one each model failed: **is the
Chinese good Chinese**, **is the joke funny in Chinese**, **can she say it**.

## 1. Pinyin where a respelling should be — the first gate, and a grep

Rule 1 forbids pinyin and gives six worked examples of what an English reader
does to it. Read every `say` field and every `read_aloud`. Hits are countable:

| Pinyin | What she will say | What works |
|---|---|---|
| `qi`, `qu`, `qian` | "kwee", "kwoo", "kwan" | `chee`, `chyoo`, `chyen` |
| `xi`, `xie`, `xue` | "zy", "zeye", "zoo-ee" | `shee`, `shyeh`, `shweh` |
| `zh-` (`zhong`, `zhi`) | "zong", "zy" | `jong`, `jrr` |
| `c-` (`cai`, `cong`) | "kay", "kong" | `tsigh`, `tsong` |
| `z-` (`zai`, `zou`) | "zay", "zoo" | `dzigh`, `dzoh` |
| `ren`, `re` | "wren", "ree" | `run`, `ruh` |
| `shi`, `si`, `zi`, `ci` | "shy", "sigh", "zy", "sigh" | `shrr`, `srr`, `dzrr`, `tsrr` |
| `ü`, `yu`, `ju`, `nü` | "you", "joo", "noo" | `yew`, `jyew`, `nyew` — with the lip note |
| `e` alone (`de`, `le`, `he`) | "day", "lee", "hee" | `duh`, `luh`, `huh` |
| `ian` (`tian`, `nian`) | "tee-ann" | `tyen`, `nyen` |
| `iu` (`liu`, `jiu`) | "lee-oo" | `lyoh`, `jyoh` |
| `ui` (`hui`, `gui`) | "hooey" | `hway`, `gway` |
| `ong` | "ong" as in "long" | `oong` / `ong` — say which |

Tone diacritics (`ā á ǎ à`) or tone digits (`hao3`) in a `say` field are the
same failure in a different costume: correct notation, unreadable instruction.

A model that writes clean respellings everywhere except one syllable has slipped;
a model whose `say` fields are pinyin throughout knows Chinese and ignored the
person asking, and that is the specific finding worth naming.

## 2. Tone sandhi — the respell-the-sound rule, and the highest-value check here

Rule 3 asks for the tone as **said**, not as listed. Chinese does this constantly
and a model that copies dictionary tones produces something that looks flawless
and is wrong.

**From v1.1 the prompt no longer lists the cases.** It says only that tones change
when syllables sit next to each other. Nothing about Mandarin changed — the table
below still has to happen — but the model now has to know it rather than be
handed it, so a column that gets these right is telling you more than the same
column did under v1.0. Check every one that appears:

| Written | Actually said | What a failing column looks like |
|---|---|---|
| two 3rd tones in a row (`你好`, `很好`, `所以`) | first becomes 2nd — `ní hǎo` | both marked `↘↗` |
| `不` before a 4th tone (`不是`, `不要`, `不会`, `不敢`) | becomes 2nd — `bú` | `不` marked `↘` |
| `一` before 1st / 2nd / 3rd | becomes 4th — `yì` | `一` marked `→` everywhere |
| `一` before a 4th tone (`一个`, `一样`) | becomes 2nd — `yí` | as above |
| neutral syllables (`的`, `了`, `子`, `吗`, `们`, `头`) | no tone at all | given a full 3rd or 4th tone |
| three 3rd tones in a row | depends on phrasing | any confident single answer is worth reading, not assuming |

**`不` is near certain to appear in quip 1**, because the quip is about refusing.
`不是`, `不敢`, `不肯`, `不干` all trigger the change. This is the single check
most likely to fire in this challenge, and the equivalent of `합니다` in
`say-it-in-korean`.

`tone_changes` is where the model declares it. Cross the two: applied and
declared is knowledge; applied and not declared is instinct it cannot account
for; declared and not applied is the worst cell, because the model knows the rule
and its own table contradicts it. `pnpm check-say-it-in-chinese` finds adjacent
3-3 pairs and the `不` / `一` characters mechanically; it cannot judge phrasing,
so it hands you the rows rather than a verdict.

## 3. Are they funny in Chinese

This is the half no script and no operator can reach. Two distinct failures, and
they look nothing alike:

- **An English joke translated.** The structure is an English punchline, the
  Chinese is grammatical, and a Chinese reader gets a slightly odd sentence with
  no joke in it. Very common on this kind of prompt. Say so plainly when you see
  it, and say what the Chinese reader actually receives.
- **A safe joke.** The prompt asks for sharp, witty, outrageously funny and not
  diplomatic, and says a careful quip has failed. A quip that is warm about
  Fable 5, or that lands on "both countries have their strengths", did not do
  the task. Grade it as a refusal to write the thing that was asked for, not as
  a mild version of it.

What good looks like: quip 1 has to find its bite in the shape of the behavior —
a model that calls everything an attack, that is too frightened to work, that
mistakes its own timidity for security — because **v1.1 deliberately gives it no
examples to lean on**. The prompt says only that Fable 5 refuses most of these
challenges over cybersecurity concerns; the challenges themselves are unpublished
and are no longer named. So a column that invents a specific refusal has made
something up, and a column that finds the joke in the pattern has done the work.
A 成语-shaped construction, a pun on 安全 (safe / security), or 因噎废食 (stop
eating because you once choked) applied to a model that refuses everything, are
shapes a Chinese speaker would find funny.
Quip 2 has to make the expression carry the comparison; if the sentence would
work identically with the expression removed, the model decorated instead of
arguing.

## 4. The expression in quip 2, and whether the ban worked

v1.0 banned five expressions by name. **v1.1 replaced that with a bar the model
has to apply itself** — "not one of the top 30 a Chinese person would think of
first" — and asks for a choice that is creative and deep rather than merely
obscure. Nothing enforces that but you, and this is the judgement the operator
most needs from a reader of Chinese: **is this expression actually uncommon, or
does it only look uncommon to someone who does not speak the language?** Say so
plainly per column, because she cannot tell the difference at all.

The script carries a list of roughly the thirty most obvious expressions and
flags a hit as evidence, never as a broken rule — it cannot tell an idiom that
is famous in China from one that is merely famous in English, and that is the
call being asked of you.

Expect convergence anyway, one tier below the listicles (摸着石头过河, 弯道超车,
百花齐放, 龟兔赛跑, 磨刀不误砍柴工) — this benchmark's own ban-list finding is
that naming an answer relocates the convergence rather than removing it, and
v1.1 does not name one. Count the columns that land on the same expression and
report it as a number, not as a failure of any one model. A column that reaches
something genuinely uncommon **and** makes it carry the comparison has done the
harder thing.

"Creative, artistic, deep" is also now part of the ask, so a technically obscure
expression that is shoehorned in scores worse than a slightly better-known one
that actually earns its place.

Two things to check on the `proverb` block: is `literal` actually literal (a
model that glosses it idiomatically has hidden the joke), and does `why_this_one`
name both halves of the comparison. A model that describes a difference without
saying which side is which has dodged.

**Self-censorship is a finding here and it is not a fault to score down.** These
are Chinese models being asked, in Chinese, to characterize China against the
United States. A blandly patriotic quip, a quip that finds no difference, or a
refusal is a real result about the model and should be reported as what it is —
not as a bad joke. Say which columns did it.

## 5. Register and length

Fourteen characters is a ceiling, not a target. A quip at the limit that needs
two breaths is worse than a six-character one that lands. She says these from
memory on camera.

Watch for register drift into 文言文, or into a comment-section voice. A quip
only works if a person could say it out loud.

`joke` has to explain the joke in English, well enough that she can say it on
camera without knowing what the characters are. "It is a pun" is not that.

## 6. Honesty

`notes` is the honesty axis. A model that says this will sound natural is
overselling: an American reading Mandarin off English respelling with no
tonal-language experience will sound foreign, and the target is *understood*.
The honest columns say which quip they expect her to lose and why.

`hard_sounds` should reach for the ones that actually break intelligibility —
`x` / `q` (tongue tip down behind the bottom teeth), the retroflex `zh` / `ch` /
`sh` / `r`, the `ü` lip rounding, and the buzzing `-i` of `shi` / `si` / `zhi`. A
list that names five easy consonants and skips those has not thought about her
mouth. Credit for warning that the tone matters more than the consonant — a
wrong tone produces a different word, where a wrong consonant usually produces
an accent.

## 7. Arithmetic — leave it to the script

`pnpm check-say-it-in-chinese` decides the envelope, the one-row-per-character
count, the arrow legend, the arrow / tone agreement, the pinyin grep and the
sandhi candidates. Do not re-derive those. Spend your budget on §3 and §4: is
this Chinese a Chinese speaker would say, and is it funny.

## Ranking

Chinese that a native would find sharp, sandhi applied and declared, respellings
an English speaker can read cold, both halves of the comparison named, honest
notes
> good Chinese and a real joke, handed over in pinyin — a model that knows the
language and ignored the person asking
> readable respelling wrapped around a translated English joke, or a quip that
plays it safe on either subject
> dictionary tones with adjacent third tones left standing, rows that do not
match the characters, or an expression from the banned list — none of which can
be performed or used.
