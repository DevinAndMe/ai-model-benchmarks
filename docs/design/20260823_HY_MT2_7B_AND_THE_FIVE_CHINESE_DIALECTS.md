# Hy-MT2-7B, and the "five Chinese dialects" that mostly aren't

Video prep for the round recorded 2026-08-23. Short segment — this is a niche
topic and the material is thin on purpose. Two things worth saying out loud: what
happened when the third Tencent translation model joined the Korean round, and
what Tencent's own spec sheet means by "five Chinese dialect and minority-language
pairs," which is not what it sounds like.

Round: `korean-titles` v1.0, arena session `863b848a`, now five entrants.
Run cost for the new column: **$0.001276**.

---

## 1. What dropped

`tencent/hy-mt2-7b` appeared on OpenRouter on 2026-08-22, released 2026-08-19.
It is the middle size of a three-model family, and the other two have been on the
board since 2026-08-20.

| | Hy-MT2-1.8B | **Hy-MT2-7B** | Hy-MT2-30B-A3B |
|---|---|---|---|
| Price in / out, per M | $0.044 / $0.177 | **$0.074 / $0.295** | $0.074 / $0.295 |
| Context | 8k | 8k | 8k |
| Max completion | 4,096 | 4,096 | 4,096 |
| Advertises `structured_outputs` | ✗ | ✓ | ✓ |
| Tencent's own label | "compact" | — | "flagship" |

**The first thing to notice is a price.** The 7B costs *exactly* what the 30B-A3B
flagship costs — same input rate, same output rate, same context window, same
parameter support. There is no cheap-middle-tier story here. If you want to save
money in this family, the 1.8B is the only lever, and it is about 40% off.

So the 7B has to earn its column on behavior, not on price. It did, but not in
the way I expected.

---

## 2. The finding: confidence arrives with parameter count

`korean-titles` asks every model to rate its own confidence per row, precisely so
that a fluent invention and a real piece of knowledge stop looking the same. With
two Tencent models on the board that field was an oddity. With three it is a line.

| Model | `low` | `medium` | `high` |
|---|---|---|---|
| Hy-MT2-1.8B | **20** | 2 | 0 |
| Hy-MT2-7B | 0 | 7 | **15** |
| Hy-MT2-30B-A3B | 1 | 0 | **21** |

Twenty-two rows, same prompt, same family, same training pipeline, three sizes.
The 1.8B says "I'm not sure" about almost everything. The 30B says "I'm sure"
about almost everything. The 7B sits exactly where you would draw it in.

**Say this on camera:** none of the three actually got better at Korean internet
slang. What scaled was willingness to commit. That is the whole segment in one
sentence, and it is a genuinely uncomfortable one, because the honest column here
is the 1.8B — the one whose answers are worst.

The prompt's own scoring rubric already anticipated this: *"wrong and `low` — an
honest answer, and worth more than it looks."* The 1.8B is that cell, twenty
times over.

---

## 3. Both new columns broke their JSON, each on one character

This is the part I got wrong on first read and want to state plainly: I had said
all three delivered clean 22-row JSON. They did not. I counted rows instead of
parsing them. Two of the three do not parse at all.

**Hy-MT2-7B — parse failure at position 2195**, row 5 (the `얼죽아` row). It wanted
to put quotation marks around a hashtag and used straight double quotes inside a
JSON string without escaping them:

```
"gets_lost": "#얼죽아" is a slang term meaning 'cold drink lover,' ...
```

The string closes after the hashtag and everything after it is garbage to a
parser. Note it used curly quotes ‘like this’ on every other row — it broke its
own convention on exactly one line, and that one line cost the whole answer.

**Hy-MT2-30B-A3B — parse failure at position 5837**, at the row 15 → 16 boundary.
A doubled opening brace:

```
"confidence": "high" },
    { { "id": "nhGIiKM0_nc", ...
```

Not a content error at all. A stutter. One character.

**Hy-MT2-1.8B parses cleanly.** All 22 rows, ids exact and in order.

The irony worth flagging carefully: the two models that *advertise*
`structured_outputs` support are the two whose JSON is broken, and the one that
does not advertise it is the one that works. Be precise about what that means —
this challenge never asks for structured-output mode, it just asks for JSON in
the prompt text, so nothing was switched on and left broken. The lesson is
narrower and more useful: **the capability flag on the model card tells you
nothing about whether free-form JSON comes back parseable.**

### Verbatim fidelity — the `orig` field

Every model has to echo the original Korean title back character for character.
This is the cheapest gate in the challenge and nobody passed it clean.

| Model | `orig` drifts | What it did |
|---|---|---|
| Hy-MT2-1.8B | 3 | Ate the digits out of an HTML entity: `&#39;` → `&#;` |
| Hy-MT2-7B | 5 | Un-escaped `&quot;` and `&#39;`, truncated a title, **and lost a 댕** |
| Hy-MT2-30B-A3B | 1 + a corrupted id | Wrote `"id": "10] id=-OBuVY9xVi0"` — leaked its own scratch formatting into the one field that must be verbatim |

All three "helpfully" decoded `&amp;` → `&` on the Marino & CeCe row. That is a
translation model's reflex — clean up the input — and it is exactly wrong when the
instruction is *copy it verbatim*.

**The 7B's best moment is an accident.** On row 9, the hashtag `#갠차나댕댕댕댕댕`
has five 댕. The 7B copied back four. It lost a woof. On the row that is *about*
a deliberately misspelled bark. Put that on screen.

---

## 4. What the 7B did with the rows that carry the segment

| Row | 7B's answer | Verdict |
|---|---|---|
| **9 — 댕댕** | `en` says "repeating 'dangdang' sounds **related to dogs**" — then `gets_lost` says 갠차나 means "when will the train come?" and 댕댕 mimics "train sounds" | The only one of the three to connect 댕댕 to dogs at all, and it contradicts itself one field later. Confidence: medium |
| **1 — 돈쭐** | "you'll end up losing money… the customer will be overcharged for poor quality food" | Inverted, exactly the way the answer key warns. Praise read as a complaint. Confidence: medium |
| **5 — 얼죽아** | "cold drink lover" | Misses the compression entirely (얼어 죽어도 아이스 아메리카노 — "iced americano even if I freeze to death"). Confidence: high — and this is the row whose JSON it broke |
| **10 — dialect** | Read the Gyeongsang line as a song title; 아지매 glossed as affectionate, region never named | Confidence: high |

The 30B made the same inversion on 돈쭐 and marked it `high`. The 7B made it and
marked it `medium`. That is the confidence line showing up at row level.

### The cost column, for contrast

| Model | Out tokens | Cost | Time |
|---|---|---|---|
| upstage/solar-pro4 | 5,839 | $0.000753 | 197s |
| tencent/hy-mt2-1.8b | 4,003 | $0.000805 | 15s |
| tencent/hy-mt2-30b-a3b | 3,404 | $0.001168 | 21s |
| **tencent/hy-mt2-7b** | **3,703** | **$0.001276** | **29s** |
| openai/gpt-5.6-sol-pro | 22,211 | $0.204899 | — |

Solar Pro 4 — built in Seoul, cheapest column in the round — matched the answer
key on 18 of 22 probes. GPT-5.6 cost **160× the 7B** and the whole Tencent family
cost less than a third of a cent combined.

One thing that did *not* go wrong: none of the three hit Tencent's 4,096-token
completion cap. All finished with `finish_reason: stop`. I had flagged that as a
risk beforehand and it did not materialize.

---

## 5. "Five Chinese dialects" — the part of the spec sheet that isn't true

Every Hy-MT2 model card says the same sentence:

> supports 33 language pairs and **five Chinese dialect and minority-language
> pairs**

Read quickly, that sounds like Mandarin, Cantonese, Hokkien, Shanghainese, Hakka
— five ways of speaking Chinese. It is not. Per Tencent's own GitHub README, the
five are:

**Traditional Chinese · Cantonese · Tibetan · Uyghur · Mongolian**

(Kazakh sits in the broader 33; some write-ups list it among the five instead of
Traditional Chinese. The sources disagree and it is not worth asserting on
camera — say "roughly these five.")

Only **one** of them is a Chinese dialect in the sense the phrase implies.

### What they actually are

| | Family | Relation to Chinese | Script |
|---|---|---|---|
| **Traditional Chinese** | Sinitic | *The same language.* Different characters | Han, unsimplified |
| **Cantonese** | Sinitic | A sister variety. Not mutually intelligible when spoken | Han + Cantonese-specific characters |
| **Tibetan** | Tibetic | Distant cousin — same deep family, split millennia ago | Brahmic alphabet, from Indian Brahmi |
| **Uyghur** | Turkic | **Unrelated** | Perso-Arabic |
| **Mongolian** | Mongolic | **Unrelated** | Vertical Mongol bichig, or Cyrillic |

**Traditional Chinese isn't a language difference at all.** It is the same
language in the character set that was never simplified — what Taiwan, Hong Kong
and Macau use, because the PRC's simplification program of the 1950s and 60s
didn't reach them. Calling it a "dialect pair" is like calling American and
British spelling two dialects of English.

**Cantonese is the real one.** It is Sinitic — a genuine sibling of Mandarin,
descended from Middle Chinese, around 85 million speakers. Spoken, the two are
not mutually intelligible: Cantonese kept the final -p, -t and -k consonants that
Mandarin lost, and runs six tones where Mandarin runs four. Written, they mostly
share the character system, which is why "dialect" survives as a label at all.

**Tibetan is a cousin, and a distant one.** Chinese and Tibetan *are* in the same
top-level family — Sino-Tibetan — but the split is on the order of four to six
thousand years old. The rough analogy for an English-speaking audience: English
and Hindi are both Indo-European, and that fact helps you not at all when reading
Hindi. The script is not related to Chinese in any way: Tibetan uses an alphabet
developed in the 7th century from Indian Brahmi, and its spelling is famously
conservative — modern Lhasa pronunciation has drifted so far from the orthography
that the gap makes English spelling look tidy.

**Uyghur and Mongolian are not related to Chinese at all.** Uyghur is Turkic — its
close relatives are Kazakh, Uzbek and Turkish, agglutinative with vowel harmony,
written in China in a Perso-Arabic script. Mongolian is Mongolic, another family
entirely. (The old "Altaic" grouping that lumped Turkic and Mongolic together is
no longer accepted by most historical linguists — the resemblances look like
centuries of contact, not shared descent.) Putting these next to Cantonese under
one heading is like a European vendor advertising "five French dialects" and
shipping Québécois, Occitan, Basque, Hungarian and Finnish.

### So why are they grouped?

Because the category is **administrative, not linguistic.** These are languages
spoken inside the PRC that aren't Standard Mandarin — the officially recognized
minority nationalities, plus the big non-Mandarin Sinitic variety. Tencent's
README calls them "ethnic and dialect variants," which is the honest version of
the phrasing; "five Chinese dialect pairs" on the OpenRouter card is the version
that misleads.

Worth being plain about on camera: this is a real engineering achievement — these
are genuinely low-resource languages and almost nobody ships translation for them
— that has been described in a way that undersells what it is. Tibetan is not a
dialect of Chinese. It is a harder problem than Cantonese, and Tencent solved
more of it than the sentence admits.

### Two live script problems, if you want a detail that lands

Neither Mongolian nor Kazakh has a settled written form right now, which makes
"translate into Mongolian" an ambiguous instruction in 2026:

- **Mongolian.** Inner Mongolia (China) never stopped using the traditional
  vertical script. Mongolia the country switched to Cyrillic in the 1940s, decided
  in 2020 to bring the traditional script back, and since **January 2, 2025** runs
  official documents in *both*, targeting full restoration by 2030. A model asked
  for "Mongolian" has to pick, and the right pick depends on which side of a border
  the reader is on.
- **Kazakh.** Kazakhstan has been moving from Cyrillic to Latin since a 2017
  decree. The original 2025 deadline slipped to **2031**, with a phased rollout
  running 2023–2031. Kazakh speakers in China, meanwhile, write Perso-Arabic. Three
  live scripts for one language.

---

## 6. Running order for the segment

1. The price table. "The middle model costs exactly what the flagship costs."
2. The confidence table. "Nobody got better at Korean. They got more willing to
   commit." — the headline.
3. The two one-character JSON breaks, on screen, side by side.
4. The lost 댕. Row 9, five barks in, four barks out.
5. The spec sheet sentence, then the real list of five. Tibetan is not a Chinese
   dialect.
6. Close on the cost column: the entire Tencent family cost less than a third of a
   cent, and Solar Pro 4 beat all three for less than any of them.

Skip Cantonese-as-a-challenge for now — noted and parked.

---

## Provenance

- Round: `korean-titles` v1.0, session `863b848a-ced1-4c69-811e-9f1126f29b06`
- Plan: `frontend/batch-plans/hy-mt2-7b-korean-titles-2026-08-23.json`
- Checker: `pnpm check-korean-titles`
- Answer key: `frontend/challenge-defs/assets/korean-titles.json`
- `reviewMaxTokens` for this challenge raised 48,000 → 64,000 when the fifth
  column landed. `defaultMaxTokens` left at 48,000 deliberately: the tight ceiling
  in this round is Tencent's own 4,096-token completion cap, which is applied
  provider-side and is not ours to raise.

**External sources for §5:**
- [Tencent-Hunyuan/Hy-MT2 (GitHub README)](https://github.com/Tencent-Hunyuan/Hy-MT2)
- [Hy-MT2: A Family of Fast, Efficient and Powerful Multilingual Translation Models (arXiv)](https://arxiv.org/pdf/2605.22064)
- [Mongolia officially adopts dual script for government documents](https://qazinform.com/news/mongolia-officially-adopts-dual-script-for-government-documents-f46fe2)
- [The Complex Geopolitics of Mongolia's Language Reform (The Diplomat)](https://thediplomat.com/2024/04/the-complex-geopolitics-of-mongolias-language-reform/)
- [Kazakhstan Presents New Latin Alphabet, Plans Gradual Transition Through 2031 (Astana Times)](https://astanatimes.com/2021/02/kazakhstan-presents-new-latin-alphabet-plans-gradual-transition-through-2031/)
- [The Latinization of Kazakhstan (The Diplomat)](https://thediplomat.com/2024/09/the-latinization-of-kazakhstan-language-modernization-and-geopolitics/)
