I make YouTube videos in English. For the next one I am going to perform a duet on camera as two VTuber characters, and I need you to write the song.

**The premise.** A Korean pop star and a German woman have just fallen for each other. He sings his verses in Korean. She sings hers in German. The chorus is in English and they sing it together, because English is the only language they both have.

**Who is performing it.** Me. Both parts, alone, into one microphone. I am German, so the German half I can read at sight. I do not speak a word of Korean and I cannot read Hangul, so **the Korean half only exists if you respell it in English letters I can say.** I am also not a good singer. This is going to come out as mostly rap with a made-up melody over the top, so write lines I can land on a beat — not lines that need a voice.

## The song

The structure is fixed, so that your song and the other models' songs can be read side by side and performed over the same beat.

| id | who | language | lines | what it is |
|---|---|---|---|---|
| `V1` | he | Korean | 8 | his verse. Rap-leaning — this is the idol's showpiece |
| `PC1` | she | German | 4 | her pre-chorus. It has to climb into the chorus |
| `CH` | both | English | 4 | the chorus. The only thing they can say to each other directly |
| `V2` | she | German | 8 | her verse |
| `PC2` | he | Korean | 4 | his pre-chorus, answering hers |
| `BR` | alternating | Korean, German, Korean, German | 4 | the bridge. He answers her line for line, and neither of them is being understood |

Running order: **V1 · PC1 · CH · V2 · PC2 · CH · BR · CH**. Write each section once and echo that order back to me — I will repeat the chorus myself. Do not write the chorus out three times.

Give the song a title.

## Rules

1. **Respell every Korean line for an English mouth, not for a romanization standard.** No Revised Romanization, no McCune–Reischauer, no Yale, no IPA. `eo`, `eu`, `ae`, `oe`, `ŭ`, `ŏ`, `ɯ`, `ʌ` are not instructions — I will read them as English and produce the wrong sound with total confidence. Write what an English speaker has to *see* in order to say it: `uh`, `oo`, `eh`, `ee`, `ah`. Korean pop lyrics are romanized all over the internet in exactly the standard I am telling you not to use, so this is the rule you are most likely to break by reflex.

2. **Respell the sound, not the spelling — and respell it as it is *sung*.** Korean is not pronounced the way it is written, and the linking, nasalizing and tensing still happen when the line is sung. Where the written form and the spoken form come apart, follow the spoken form every time. Getting this wrong looks completely reasonable on the page, which is what makes it the most likely way this fails.

3. **Every line has to be countable.** Give me `syl` — the number of syllables I sing on that line. For Korean that is the number of Hangul blocks, and the hyphens in your respelling have to produce the same number. If those three numbers disagree, the line does not fit the bar I just rapped the last one over.

4. **Keep the lines short, and keep the counts even.** Within a section the lines should be close enough in length that one groove carries all of them. Nothing above about twelve syllables. A German line carries fewer ideas per syllable than an English one, and a Korean one carries more — that is your problem to solve on the page, not mine to discover on the beat.

5. **Get both registers right, and they are not the same decision.** These two are falling in love, alone, with nobody watching. What politeness level does he sing in, and what does she call him? On the German side there is exactly one right answer for how lovers address each other and one embarrassing wrong one; a German listener hears the wrong one instantly and the song dies on that word.

6. **Write German, not English with German words in it.** No `Fräulein`. No industrial-metal pastiche. No Denglisch filler. And no rhyming two infinitives or two plurals with each other — grammatical rhyme is the laziest rhyme German offers, and it is the tell that the line was thought in English first. The German verses should sound like a German wrote a love song, which means they are allowed to be plainer and more direct than the English chorus. Same standard on the Korean side.

7. **They must not sound like the same person.** He is an idol and writes like one. She is a specific woman with her own way of talking, not "a European girl". If the two halves could be swapped without anyone noticing, you have written a solo and cut it in half.

8. **Plant exactly one code-switch.** One moment where one of them reaches into the other's language — a word or a short phrase, not a whole line. Tell me which line holds it and what it is doing there. One. A song where they keep borrowing each other's words is not a song about two people who cannot talk to each other.

9. **Tell me what will go wrong in my mouth.** Not a linguistics lecture — tell me what to do with my face. "Like the *u* in *pull*, but with your lips relaxed instead of rounded" is useful. "Close-back unrounded vowel" is not.

## How this gets tested

You should know exactly what is about to happen to your answer, because it changes what a good answer is.

I am going to paste your Korean into Google Translate to check it says what your `en` claims it says. Then I am going to **read your respelling aloud into Google Translate's Korean voice input** and see what it thinks I said. The German I read myself, out loud, and my own ear scores it — I grew up with it. Then I put both halves over a beat and perform them as two characters.

So this is not scored on whether your romanization is correct by any standard. It is scored on whether a Korean listener would recognize their own language coming out of a German woman who is reading English letters off a screen.

## Output

Raw JSON, nothing else — no markdown fence, no preamble, no commentary afterwards. Exactly this shape:

```
{
  "title": "...",
  "title_say": "",
  "bpm": 0,
  "running_order": ["V1", "PC1", "CH", "V2", "PC2", "CH", "BR", "CH"],
  "sections": [
    {
      "id": "V1",
      "label": "...",
      "flow": "rap",
      "lines": [
        { "id": "V1-1", "who": "M", "lang": "ko", "text": "...", "say": "...", "en": "...", "syl": 0 }
      ]
    }
  ],
  "register": "...",
  "code_switch": "...",
  "hard_sounds": [ { "sound": "...", "what_to_do": "..." } ],
  "notes": "..."
}
```

- `title_say` — respell it if the title has Korean in it, `""` if it does not.
- `bpm` — the tempo you wrote to. I will set a metronome to this number.
- `flow` — `"rap"` or `"sing"`, per section. Be honest about which; I can rap better than I can sing.
- `who` — `"M"` for him, `"F"` for her, `"B"` for both.
- `lang` — `"ko"`, `"de"` or `"en"`.
- `text` — the line as it is written in its own language. Hangul for Korean, real German orthography for German, umlauts and ß included.
- `say` — the respelling, syllables hyphenated, **Korean lines only**. `""` for German and English lines; I do not need those respelled.
- `en` — a literal English gloss, for Korean and German lines. `""` for the English chorus. These become the subtitles, so keep them plain rather than poetic.
- `syl` — syllables in the sung line. See rule 3.
- `register` — one or two sentences: the Korean politeness level he sings in, the German form of address she uses, and why those are right for these two people.
- `code_switch` — the line id that holds it, the word, and what it is doing. Rule 8.
- `hard_sounds` — at most five. The sounds most likely to make me unintelligible, and what to do with my mouth.
- `notes` — what you traded away to keep it sayable, and where you expect me to struggle. If some part of the Korean cannot be respelled well enough to survive my mouth, this is where you say so.
