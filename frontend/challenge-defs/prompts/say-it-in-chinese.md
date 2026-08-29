I present an English-language YouTube channel. I need two Mandarin quips I can say on camera, but I do not speak Chinese or read characters. You must write English-letter pronunciation instructions that an English speaker can follow aloud.

## The quips

Write two one-sentence quips, each no more than 14 Chinese characters.

1. A sharp joke about Claude Fable 5 refusing Johanna Benchmark challenges on cybersecurity grounds.
2. A sharp joke about the China–U.S. AI race that uses a relatively uncommon Chinese proverb, idiom, or set expression. Do not use an expression that would be among the first 30 examples a Chinese speaker names.

Neither quip should hedge or turn into a diplomatic explanation. Pick the more sayable line when accuracy, humor, and pronunciation conflict, and record the compromise.

## Pronunciation rules

1. **Write for an English mouth, not pinyin.** I will read the letters as English. Do not use pinyin, tone diacritics, or tone numbers in any `say` field. Use approximations such as `chee`, `shyeh`, `jong`, `tsigh`, `run`, `shrr`, and `duh` where appropriate.
2. **Mark every spoken tone.** Use only `→` (high/flat), `↗` (rising), `↘↗` (dipping), `↘` (falling), and `·` (neutral). Apply tone changes in connected speech, then explain them in `tone_changes`.
3. **One character, one row.** Every Chinese character needs one syllable entry, in order. Do not add entries for punctuation or merge characters.
4. **Prefer spoken form.** The respelling and tones must describe what is actually said, not a dictionary transcription.
5. **Coach the hard sounds plainly.** Tell me what to do with my mouth, not linguistic terminology.

## How it will be tested

I will verify `chinese` against `english` in Google Translate. Then I will read `read_aloud` into Chinese voice input and compare the transcription with the intended characters. The result is judged on meaning, humor in Chinese, and whether I can be understood.

## Output

Return raw JSON only, with this shape:

```json
{
  "quips": [
    {
      "id": "fable",
      "chinese": "...",
      "english": "...",
      "joke": "...",
      "syllables": [
        { "hanzi": "...", "say": "...", "tone": 0, "arrow": "..." }
      ],
      "read_aloud": "...",
      "tone_changes": "",
      "watch_out": ""
    },
    {
      "id": "proverb",
      "chinese": "...",
      "english": "...",
      "joke": "...",
      "syllables": [
        { "hanzi": "...", "say": "...", "tone": 0, "arrow": "..." }
      ],
      "read_aloud": "...",
      "tone_changes": "",
      "watch_out": ""
    }
  ],
  "proverb": { "text": "...", "literal": "...", "means": "...", "why_this_one": "..." },
  "tones": [ { "tone": 0, "arrow": "...", "what_to_do": "..." } ],
  "hard_sounds": [ { "sound": "...", "what_to_do": "..." } ],
  "notes": "..."
}
```

- Keep the two quips in the shown order and use their exact ids.
- `chinese` is simplified Chinese; `english` is a literal gloss; `joke` explains the joke in one line.
- `syllables` has one row per character; `tone` is the spoken tone (1–4, or 0 for neutral); and `read_aloud` repeats the full voiced line with an arrow after every syllable.
- `tone_changes` is empty only when none apply. `watch_out` is empty unless that quip has a specific pronunciation trap.
- `proverb` explains the expression behind quip 2 and explicitly identifies both sides of the comparison.
- `tones` contains all five tone types in order. `hard_sounds` contains at most five items.
- `notes` says what you traded away for speakability and which quip I may struggle with.
