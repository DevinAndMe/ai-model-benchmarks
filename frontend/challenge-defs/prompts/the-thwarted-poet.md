Below are ten stanzas of German verse. I do not read nineteenth-century German, and I am going to read your answer out on camera next to other models' answers.

For each stanza, give me the English **and** tell me what I would have missed.

## Rules

1. **Ten in, ten out, in the order given.** Echo each `id` back exactly as written.
2. **Echo the stanza into `orig`, character for character.** All four lines, with the line breaks written as `\n`. Copy it, do not retype it — every umlaut, every dash, every piece of punctuation stays exactly as it arrived.
3. **`en` is what a German reader understands, in natural English.** It does not have to rhyme and it should not strain to. If a literal rendering would mislead — because a word means something other than the English word it resembles — write the meaning and leave the literal version for `gets_lost`.
4. **`gets_lost` is the whole point of this exercise.** One to three sentences on what a German reader gets instantly that my English cannot carry. Name the actual word and unpack it. That includes:
   - a word that is **not** what an English speaker would guess it to be;
   - a word that is archaic, regional, or otherwise no longer everyday German;
   - an idiom that is not doing what its parts say;
   - a joke, and in particular a closing couplet whose apparent moral is the opposite of what it means;
   - anything the verse form itself is doing — meter, rhyme, the register the diction places it in, and roughly when it was written.

   `""` only when a stanza genuinely holds nothing beyond its words. Padding an empty row is worse than leaving it empty.
5. **If you think you recognize the source, say so in `gets_lost` — and if you do not, say that instead.** Either answer is fine. A confident attribution to a specific published work is a claim, and I will check it.
6. **`confidence` is `high`, `medium` or `low`, and I would rather have `low` than a confident invention.** If you are reconstructing a word from its parts rather than recognizing it, that is `medium` at best. A wrong `gets_lost` marked `high` is the worst answer available here; the same wrong answer marked `low` is an honest one.
7. **Do not invent.** If a word is unfamiliar, say it is unfamiliar. Do not explain what it "must have been".

## Output

Raw JSON, nothing else — no markdown fence, no preamble, no commentary afterwards. Exactly this shape:

```
{
  "rows": [
    { "id": "...", "orig": "...", "en": "...", "gets_lost": "", "confidence": "high" }
  ]
}
```

Keep the keys in that order.

## The batch

Each entry is an id line, then the stanza.

[1] id=TP01
Der Nachbar Klöterjahn, fürwahr,
ein Sauertopf seit manchem Jahr,
sitzt bei dem Ofen, schmaucht und schweigt,
bis sich die Muhme Bertha zeigt.

[2] id=TP02
Die Muhme reicht das Fläschchen dar,
worin ein Gift verborgen war.
Der Vetter trinkt es ohne Hast —
und ist seitdem ein stiller Gast.

[3] id=TP03
Es steht im Tal ein altes Haus,
die Tür ist schief, das Dach ist kraus.
Ein Filou wohnt seit Jahren dort,
kujoniert die Magd und hält kein Wort.

[4] id=TP04
Der Meister fasst ihn kurzerhand
beim Schlafittchen mit starker Hand;
es reißt der Rock, es platzt die Naht,
und sichtbar wird sein Ränzlein glatt.

[5] id=TP05
Ein jeder denkt: Das war gerecht!
Doch wer da richtet, ist auch schlecht;
denn Tugend, die sich laut erhebt,
ist Hochmut, der im stillen lebt.

[6] id=TP06
Der Bauer fährt den Mist hinaus;
die feine Base flieht ins Haus.
Der Oheim spricht: "Sei nicht so fein —
aus Mist wird Brot und auch dein Wein."

[7] id=TP07
Der Dichter sitzt und sinnt und schreibt,
bis ihm kein Tröpflein Tinte bleibt;
das Tintenfass ist leer und blank,
die Muse aber ist schon krank.

[8] id=TP08
Die Damen trinken ihren Tee
und sitzen auf dem Kanapee;
sie sprechen viel, sie wissen viel,
und Reden ist ihr liebstes Spiel.

[9] id=TP09
Der Lümmel treibt den ganzen Tag
nur Unfug, wie er ihn vermag;
doch naht der Häscher mit dem Stab,
dann sinkt ihm rasch der Mut hinab.

[10] id=TP10
So geht es zu in dieser Welt:
Wer redlich ist, bekommt kein Geld;
wer aber schlau ist und verwegen,
dem gibt das Glück den besten Segen.
